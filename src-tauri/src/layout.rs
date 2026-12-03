//! 判定視窗屬於哪個工作區，用來選擇新分頁的目標視窗與收攏視窗。
//!
//! 「專屬視窗」是所有存活窗格都歸屬於同一個工作區的視窗。混裝了未歸類或其他工作區窗格的
//! 視窗不算，避免在使用者另作他用的視窗裡插入新分頁。

use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::time::Instant;

use crate::model::{SessionKey, WindowId};
use crate::registry::{Registry, SessionNode};

/// 工作區的所有專屬視窗與各自的視窗序號，依視窗 ID 排列。
fn dedicated_windows(workspace_id: &str, nodes: &[SessionNode]) -> Vec<(WindowId, u32)> {
    // window_id → (是否全屬此工作區, 最小視窗序號)；BTreeMap 讓同分時的結果固定。
    let mut windows: BTreeMap<WindowId, (bool, u32)> = BTreeMap::new();
    for node in nodes.iter().filter(|n| n.alive) {
        let owned = node.workspace_id.as_deref() == Some(workspace_id);
        let entry = windows.entry(node.window_id).or_insert((true, node.window_index));
        entry.0 &= owned;
        entry.1 = entry.1.min(node.window_index);
    }
    windows.into_iter().filter(|(_, (owned, _))| *owned).map(|(id, (_, index))| (id, index)).collect()
}

/// 找出工作區的專屬視窗。
///
/// 多個符合時選最近經由 Cue 聚焦過的；都沒聚焦過時選視窗序號最小（最前面）者。
pub fn dedicated_window(
    workspace_id: &str,
    nodes: &[SessionNode],
    focus_history: &HashMap<WindowId, Instant>,
) -> Option<WindowId> {
    dedicated_windows(workspace_id, nodes)
        .into_iter()
        // 聚焦過的排在前面且越新越前；Reverse(None) 比任何 Reverse(Some) 大。
        .min_by_key(|(id, index)| (Reverse(focus_history.get(id).copied()), *index))
        .map(|(id, _)| id)
}

/// 要收攏的視窗。
#[derive(Debug, PartialEq, Eq)]
pub struct GatherPlan {
    /// 專屬視窗，由後到前排列，同工作區的視窗相鄰。
    pub windows: Vec<WindowId>,
    /// 混裝了其他窗格而不移動的視窗數。
    pub mixed_windows: usize,
}

/// 找出這些工作區的專屬視窗。收攏不改變視窗的前後順序，所以依目前的前後順序排列，
/// 疊放時前面的視窗才不會蓋住後面視窗的標題列。
pub fn gather_plan(workspace_ids: &[String], nodes: &[SessionNode]) -> GatherPlan {
    let mut groups: Vec<Vec<(WindowId, u32)>> =
        workspace_ids.iter().map(|id| dedicated_windows(id, nodes)).collect();
    for group in &mut groups {
        group.sort_by_key(|(_, index)| Reverse(*index));
    }
    // 最前面的視窗越靠前的工作區排越後面。
    groups.sort_by_key(|group| Reverse(group.last().map(|(_, index)| *index)));
    let windows: Vec<WindowId> = groups.into_iter().flatten().map(|(id, _)| id).collect();

    let occupied: HashSet<WindowId> = nodes
        .iter()
        .filter(|n| n.alive && n.workspace_id.as_ref().is_some_and(|id| workspace_ids.contains(id)))
        .map(|n| n.window_id)
        .collect();
    GatherPlan { mixed_windows: occupied.len() - windows.len(), windows }
}

/// 把一個工作區的分頁合併到同一個視窗的計畫。
#[derive(Debug, Default, PartialEq, Eq)]
pub struct MergePlan {
    /// 要放在一起的分頁，各以其中一個窗格代表；其他分頁併入第一個分頁所在的視窗。
    pub tabs: Vec<SessionKey>,
    /// 沒有專屬視窗，要先把第一個分頁移到新視窗。
    pub needs_new_window: bool,
    /// 分割窗格屬於不同工作區（或未歸類）而不移動的分頁數。
    pub mixed_tabs: usize,
}

/// 只移動所有窗格都屬於這個工作區的分頁，併入它的專屬視窗。
pub fn merge_plan(
    workspace_id: &str,
    nodes: &[SessionNode],
    focus_history: &HashMap<WindowId, Instant>,
) -> MergePlan {
    let target = dedicated_window(workspace_id, nodes, focus_history);
    // 專屬視窗排最前面，其餘依視窗前後與分頁順序。
    let mut tabs: BTreeMap<_, Vec<&SessionNode>> = BTreeMap::new();
    for node in nodes.iter().filter(|n| n.alive) {
        let position = (Some(node.window_id) != target, node.window_index, node.window_id, node.tab_index);
        tabs.entry(position).or_default().push(node);
    }

    let mut plan = MergePlan { needs_new_window: target.is_none(), ..MergePlan::default() };
    for panes in tabs.values() {
        let owned = panes.iter().filter(|n| n.workspace_id.as_deref() == Some(workspace_id)).count();
        if owned == panes.len() {
            plan.tabs.push(panes[0].key.clone());
        } else if owned > 0 {
            plan.mixed_tabs += 1;
        }
    }
    plan
}

/// 「新分頁」的目標視窗：有專屬視窗就用它；`None` 表示交給腳本使用最前視窗
/// （沒有任何視窗時由腳本改開新視窗）。
pub fn resolve_new_tab_target(workspace_id: &str, registry: &Registry) -> Option<WindowId> {
    dedicated_window(workspace_id, registry.nodes(), registry.focus_history())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{SessionKind, Status};
    use std::time::Duration;

    fn pane(id: &str, workspace: Option<&str>, window_id: WindowId, window_index: u32) -> SessionNode {
        SessionNode {
            id: format!("iterm2:{id}"),
            key: SessionKey::Iterm2 { unique_id: id.into() },
            kind: SessionKind::Zsh,
            status: Status::Idle,
            workspace_id: workspace.map(str::to_string),
            cwd: None,
            tty: String::new(),
            label: None,
            default_name: "zsh".into(),
            location_hint: String::new(),
            window_id,
            window_index,
            tab_index: 1,
            alive: true,
            hook: Default::default(),
        }
    }

    fn exited(mut node: SessionNode) -> SessionNode {
        node.alive = false;
        node.status = Status::Exited;
        node
    }

    fn none() -> HashMap<WindowId, Instant> {
        HashMap::new()
    }

    #[test]
    fn window_with_only_workspace_panes_is_dedicated() {
        let nodes = [pane("A", Some("a"), 10, 1), pane("B", Some("a"), 10, 1)];
        assert_eq!(dedicated_window("a", &nodes, &none()), Some(10));
    }

    #[test]
    fn window_mixed_with_other_workspace_is_excluded() {
        let nodes = [pane("A", Some("a"), 10, 1), pane("B", Some("b"), 10, 1)];
        assert_eq!(dedicated_window("a", &nodes, &none()), None);
        assert_eq!(dedicated_window("b", &nodes, &none()), None);
    }

    #[test]
    fn unclassified_pane_disqualifies_window() {
        let nodes = [
            pane("A", Some("a"), 10, 1),
            pane("B", None, 10, 1),
            pane("C", Some("a"), 20, 2),
        ];
        assert_eq!(dedicated_window("a", &nodes, &none()), Some(20));
    }

    #[test]
    fn exited_panes_are_ignored() {
        let nodes = [pane("A", Some("a"), 10, 1), exited(pane("B", None, 10, 1))];
        assert_eq!(dedicated_window("a", &nodes, &none()), Some(10));

        let only_exited = [exited(pane("A", Some("a"), 10, 1))];
        assert_eq!(dedicated_window("a", &only_exited, &none()), None);
    }

    #[test]
    fn most_recently_focused_candidate_wins() {
        let nodes = [
            pane("A", Some("a"), 10, 1),
            pane("B", Some("a"), 20, 2),
            pane("C", Some("a"), 30, 3),
        ];
        let now = Instant::now();
        let history = HashMap::from([(20, now), (30, now + Duration::from_secs(1))]);
        assert_eq!(dedicated_window("a", &nodes, &history), Some(30));
    }

    #[test]
    fn focused_candidate_beats_unfocused_front_window() {
        let nodes = [pane("A", Some("a"), 10, 1), pane("B", Some("a"), 20, 2)];
        let history = HashMap::from([(20, Instant::now())]);
        assert_eq!(dedicated_window("a", &nodes, &history), Some(20));
    }

    #[test]
    fn unfocused_candidates_pick_smallest_window_index() {
        let nodes = [pane("A", Some("a"), 10, 3), pane("B", Some("a"), 20, 1), pane("C", Some("a"), 30, 2)];
        assert_eq!(dedicated_window("a", &nodes, &none()), Some(20));
    }

    #[test]
    fn focus_of_non_candidate_window_is_irrelevant() {
        let nodes = [pane("A", Some("a"), 10, 2), pane("B", Some("b"), 20, 1)];
        let history = HashMap::from([(20, Instant::now())]);
        assert_eq!(dedicated_window("a", &nodes, &history), Some(10));
    }

    fn ids(list: &[&str]) -> Vec<String> {
        list.iter().map(|id| id.to_string()).collect()
    }

    #[test]
    fn gathers_dedicated_windows_back_to_front_and_counts_mixed_ones() {
        let nodes = [
            pane("A", Some("a"), 10, 1),
            pane("B", Some("a"), 20, 3),
            // 與未歸類窗格混裝。
            pane("C", Some("a"), 30, 2),
            pane("D", None, 30, 2),
            // 其他工作區與未歸類的視窗不算。
            pane("E", Some("b"), 40, 4),
            pane("F", None, 50, 5),
        ];
        assert_eq!(gather_plan(&ids(&["a"]), &nodes), GatherPlan { windows: vec![20, 10], mixed_windows: 1 });
        assert_eq!(gather_plan(&ids(&["c"]), &nodes), GatherPlan { windows: vec![], mixed_windows: 0 });
    }

    #[test]
    fn gathering_all_keeps_each_workspace_together() {
        let nodes = [
            pane("A", Some("a"), 10, 1),
            pane("B", Some("b"), 20, 2),
            pane("C", Some("a"), 30, 3),
            // 兩個工作區混裝的視窗只算一個。
            pane("D", Some("a"), 40, 4),
            pane("E", Some("b"), 40, 4),
        ];
        // a 有最前面的視窗，整組排在 b 之後（較前面）。
        assert_eq!(
            gather_plan(&ids(&["a", "b", "empty"]), &nodes),
            GatherPlan { windows: vec![20, 30, 10], mixed_windows: 1 }
        );
    }

    fn tab(id: &str, workspace: Option<&str>, window: u32, tab_index: u32) -> SessionNode {
        SessionNode { tab_index, ..pane(id, workspace, i64::from(window) * 10, window) }
    }

    fn merged(workspace: &str, nodes: &[SessionNode]) -> (Vec<String>, bool, usize) {
        let plan = merge_plan(workspace, nodes, &none());
        (plan.tabs.iter().map(|key| key.as_id()).collect(), plan.needs_new_window, plan.mixed_tabs)
    }

    #[test]
    fn merges_tabs_into_the_dedicated_window() {
        let nodes = [
            tab("A", Some("a"), 1, 2),
            tab("B", Some("b"), 1, 1),
            // 同一分頁的分割窗格只算一個分頁。
            tab("C", Some("a"), 2, 1),
            tab("D", Some("a"), 2, 1),
        ];
        assert_eq!(merged("a", &nodes), (ids(&["iterm2:C", "iterm2:A"]), false, 0));
    }

    #[test]
    fn needs_new_window_when_every_window_is_mixed() {
        let nodes = [
            tab("A", Some("a"), 1, 1),
            tab("B", None, 1, 2),
            tab("C", Some("a"), 2, 1),
            tab("D", Some("b"), 2, 2),
        ];
        assert_eq!(merged("a", &nodes), (ids(&["iterm2:A", "iterm2:C"]), true, 0));
    }

    #[test]
    fn tabs_with_foreign_panes_stay_and_exited_panes_are_ignored() {
        let nodes = [
            tab("A", Some("a"), 1, 1),
            tab("B", None, 1, 1),
            tab("C", Some("a"), 1, 2),
            exited(tab("D", Some("b"), 1, 2)),
            tab("E", Some("b"), 1, 3),
        ];
        assert_eq!(merged("a", &nodes), (ids(&["iterm2:C"]), true, 1));
        assert_eq!(merged("c", &nodes), (vec![], true, 0));
    }

    #[test]
    fn no_candidate_returns_none() {
        assert_eq!(dedicated_window("a", &[], &none()), None);
        let nodes = [pane("A", Some("b"), 10, 1)];
        assert_eq!(dedicated_window("a", &nodes, &none()), None);
        assert_eq!(resolve_new_tab_target("a", &Registry::new()), None);
    }
}
