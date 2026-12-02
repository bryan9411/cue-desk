//! 節點登錄：合併每輪探索結果，管理節點生命週期並回寫設定檔的節點資訊。
//!
//! - 節點身分一律用 [`SessionKey`]；視窗序號、分頁序號只用於位置提示。
//! - 消失的節點（使用者在終端機關掉）直接移除，連同設定檔裡的名稱等紀錄。iTerm2 重啟後
//!   所有 `unique ID` 都會改變，舊節點因此全部移除，新節點依歸屬規則重新認領，不做跨 ID 的猜測對應。
//! - `Running`／`Waiting`／`Done` 只由 Hook 設定，合併不改變存活節點的狀態；聚焦時 `Done` 回到 `Idle`。

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::time::Instant;

use serde::Serialize;

use crate::attribution::WorkspaceRoots;
use crate::config::{CueConfig, NodeMeta};
use crate::model::{DiscoveredSession, SessionKey, SessionKind, Status, WindowId};
use crate::process::Foreground;

/// 側邊欄上的一個工作階段節點。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionNode {
    /// `SessionKey` 的穩定字串形式，同時是前端節點 id 與設定檔 `nodes` 的鍵。
    pub id: String,
    #[serde(skip)]
    pub key: SessionKey,
    pub kind: SessionKind,
    pub status: Status,
    /// 所屬工作區；`None` 為未歸類。
    pub workspace_id: Option<String>,
    /// 前景程式的工作目錄；無法取得時為 `None`。
    pub cwd: Option<PathBuf>,
    pub tty: String,
    /// 使用者自訂標籤（來自設定檔）。
    pub label: Option<String>,
    /// 類型名稱（`claude`、`gemini`、`zsh` 或執行檔名）。
    pub default_name: String,
    /// iTerm2：「視窗 N · 分頁 M」；Terminal.app：「視窗 N」。只用於顯示。
    pub location_hint: String,
    pub window_id: WindowId,
    /// 視窗由前到後的序號（1 起算），聚焦或切換視窗後會改變。
    #[serde(skip)]
    pub window_index: u32,
    pub tab_index: u32,
    /// 最近一次探索是否仍存在。
    pub alive: bool,
    /// Hook 附帶的 CLI 資訊；只儲存，不送給前端。
    #[serde(skip)]
    pub hook: HookExtra,
}

/// Hook 訊息附帶的選用欄位。
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct HookExtra {
    pub cli_session_id: Option<String>,
    pub transcript_path: Option<String>,
}

/// 單一工作階段的狀態變動（`session-status-update` 事件內容）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusUpdate {
    pub session_id: String,
    pub status: Status,
    /// 這次變動後的狀態版本號；前端以此判斷它和快照誰比較新。
    pub revision: u64,
    /// 變動前的狀態；只供 Rust 端判斷狀態轉變，不送給前端。
    #[serde(skip)]
    pub previous: Status,
}

impl StatusUpdate {
    /// 這次是否由其他狀態轉為 `Done`；同一工作階段重複回報 `Done` 不算。
    pub fn became_done(&self) -> bool {
        self.status == Status::Done && self.previous != Status::Done
    }
}

impl SessionNode {
    /// 顯示名稱：有自訂標籤時用標籤，否則用類型名稱。
    pub fn name(&self) -> &str {
        self.label.as_deref().unwrap_or(&self.default_name)
    }
}

/// 一次合併的結果，供探索迴圈決定是否送出事件與寫檔。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct MergeOutcome {
    /// 節點清單有變動（需要送出 `sessions-updated`）。
    pub nodes_changed: bool,
    /// 設定檔的 `nodes` 有變動（需要寫檔）。
    pub config_changed: bool,
}

/// 所有節點，保持出現順序（既有節點位置不變，新節點接在後面）。
#[derive(Debug, Clone, Default)]
pub struct Registry {
    nodes: Vec<SessionNode>,
    /// 經由 Cue 聚焦過的視窗與最後聚焦時間，用來在多個候選視窗中挑選。
    focus_history: HashMap<WindowId, Instant>,
    /// 狀態版本號：Hook 或聚焦每改變一次狀態就加一。快照與狀態事件走不同管道送到前端，
    /// 抵達順序不一定等於發生順序，前端靠它丟掉較舊的一方。
    status_revision: u64,
}

impl Registry {
    pub fn new() -> Self {
        Self::default()
    }

    /// 清空節點與聚焦紀錄（切換後端時）。版本號保留，歸零的話前端會把之後的事件當成舊的而丟掉。
    pub fn clear(&mut self) {
        self.nodes.clear();
        self.focus_history.clear();
    }

    pub fn status_revision(&self) -> u64 {
        self.status_revision
    }

    pub fn nodes(&self) -> &[SessionNode] {
        &self.nodes
    }

    pub fn get(&self, id: &str) -> Option<&SessionNode> {
        self.nodes.iter().find(|n| n.id == id)
    }

    pub fn focus_history(&self) -> &HashMap<WindowId, Instant> {
        &self.focus_history
    }

    /// 記錄視窗剛被聚焦。
    pub fn record_focus(&mut self, window_id: WindowId) {
        self.focus_history.insert(window_id, Instant::now());
    }

    /// 合併一輪探索結果。
    ///
    /// - `foregrounds`：以 tty 為鍵的前景程式（[`crate::process::foreground_by_tty`]）。
    /// - `cwds`：以前景程式 pid 為鍵的工作目錄（[`crate::process::cwds`]）。
    /// - 本輪沒探索到的節點直接移除；終端機未執行時傳入空的 `discovered`，所有節點都會移除。
    ///
    /// 前景程式暫時查不到（`ps` 取樣競態）時沿用既有類型；cwd 暫時取不到時沿用既有 cwd，
    /// 新節點則歸為未歸類，下一輪再補。
    pub fn merge(
        &mut self,
        discovered: &[DiscoveredSession],
        foregrounds: &HashMap<String, Foreground>,
        cwds: &HashMap<i32, PathBuf>,
        roots: &WorkspaceRoots<String>,
        config: &mut CueConfig,
    ) -> MergeOutcome {
        let before = self.nodes.clone();
        let mut index: HashMap<SessionKey, usize> =
            self.nodes.iter().enumerate().map(|(i, n)| (n.key.clone(), i)).collect();
        let mut seen: HashSet<SessionKey> = HashSet::new();

        for d in discovered {
            // 同一身分重複回報時只取第一筆。
            if !seen.insert(d.key.clone()) {
                continue;
            }
            let fg = foregrounds.get(&d.tty);
            let cwd = fg.and_then(|f| cwds.get(&f.pid)).cloned();

            if let Some(&i) = index.get(&d.key) {
                let node = &mut self.nodes[i];
                if let Some(fg) = fg {
                    node.kind = fg.kind.clone();
                }
                if cwd.is_some() {
                    node.cwd = cwd;
                }
                node.tty = d.tty.clone();
                node.location_hint = location_hint(d);
                node.window_id = d.window_id;
                node.window_index = d.window_index;
                node.tab_index = d.tab_index;
            } else {
                let id = d.key.as_id();
                let kind = fg
                    .map(|f| f.kind.clone())
                    .or_else(|| config.nodes.get(&id).and_then(|m| m.last_kind.clone()))
                    .unwrap_or(SessionKind::Zsh);
                index.insert(d.key.clone(), self.nodes.len());
                self.nodes.push(SessionNode {
                    id,
                    key: d.key.clone(),
                    default_name: default_name(&kind),
                    kind,
                    status: Status::Idle,
                    workspace_id: None,
                    cwd,
                    tty: d.tty.clone(),
                    label: None,
                    location_hint: location_hint(d),
                    window_id: d.window_id,
                    window_index: d.window_index,
                    tab_index: d.tab_index,
                    alive: true,
                    hook: HookExtra::default(),
                });
            }
        }

        // 關掉的工作階段不保留：身分不會再出現，留下的名稱也用不到。
        let mut forgot = false;
        self.nodes.retain(|n| {
            let open = seen.contains(&n.key);
            if !open {
                forgot |= config.forget_node(&n.id);
            }
            open
        });

        // 歸屬、標籤與名稱每輪重算。
        self.reattribute(roots);
        for node in &mut self.nodes {
            node.label = config
                .nodes
                .get(&node.id)
                .and_then(|m| m.label.clone())
                .filter(|l| !l.trim().is_empty());
            node.default_name = default_name(&node.kind);
        }

        // 視窗關閉後其 ID 不會再出現，留著只會累積。
        let open_windows: HashSet<WindowId> =
            self.nodes.iter().filter(|n| n.alive).map(|n| n.window_id).collect();
        self.focus_history.retain(|w, _| open_windows.contains(w));

        let config_changed = sync_config(&self.nodes, config) | forgot;
        MergeOutcome { nodes_changed: self.nodes != before, config_changed }
    }

    /// 套用 Hook 回報的狀態到 tty 相符的存活節點（`tty` 須已正規化），回傳要送給前端的更新。
    ///
    /// 找不到節點、或狀態為 `Exited`（Hook 不能把工作階段標為已關閉）時不做任何事。同一 tty 理論上只有一個節點，
    /// 若有多個則全部更新。附帶欄位只覆蓋有值的部分。
    pub fn set_status_by_tty(&mut self, tty: &str, status: Status, extra: HookExtra) -> Vec<StatusUpdate> {
        if status == Status::Exited {
            return Vec::new();
        }
        let revision = self.status_revision + 1;
        let mut updates = Vec::new();
        for node in self.nodes.iter_mut().filter(|n| n.alive && n.tty == tty) {
            let previous = node.status;
            node.status = status;
            if extra.cli_session_id.is_some() {
                node.hook.cli_session_id.clone_from(&extra.cli_session_id);
            }
            if extra.transcript_path.is_some() {
                node.hook.transcript_path.clone_from(&extra.transcript_path);
            }
            updates.push(StatusUpdate { session_id: node.id.clone(), status, revision, previous });
        }
        if !updates.is_empty() {
            self.status_revision = revision;
        }
        updates
    }

    /// 狀態為 `Waiting` 的存活節點數，即 Dock 徽章的數字。
    pub fn waiting_count(&self) -> usize {
        self.nodes.iter().filter(|n| n.alive && n.status == Status::Waiting).count()
    }

    /// 使用者聚焦後把 `Done` 改回 `Idle`；狀態不是 `Done` 時回傳 `None`。
    pub fn acknowledge_done(&mut self, id: &str) -> Option<StatusUpdate> {
        let node = self.nodes.iter_mut().find(|n| n.id == id && n.status == Status::Done)?;
        node.status = Status::Idle;
        self.status_revision += 1;
        Some(StatusUpdate {
            session_id: node.id.clone(),
            status: Status::Idle,
            revision: self.status_revision,
            previous: Status::Done,
        })
    }

    /// 依工作區根目錄重算所有節點的歸屬。已結束的節點以最後 cwd 歸屬，
    /// 工作區被移除後不會留下指向不存在 id 的節點。
    pub fn reattribute(&mut self, roots: &WorkspaceRoots<String>) {
        for node in &mut self.nodes {
            node.workspace_id = node.cwd.as_deref().and_then(|cwd| roots.attribute(cwd));
        }
    }

    /// 快照的「未歸類」區：存活、不屬於任何工作區、且不在忽略清單中的節點。
    /// 已結束的未歸類節點沒有可用的操作，不列入。
    pub fn unclassified<'a>(&'a self, ignored: &'a [String]) -> impl Iterator<Item = &'a SessionNode> {
        self.nodes
            .iter()
            .filter(move |n| n.alive && n.workspace_id.is_none() && !ignored.contains(&n.id))
    }

    /// 屬於指定工作區的節點（含已結束）。
    pub fn in_workspace<'a>(&'a self, workspace_id: &'a str) -> impl Iterator<Item = &'a SessionNode> {
        self.nodes.iter().filter(move |n| n.workspace_id.as_deref() == Some(workspace_id))
    }
}

/// 類型名稱。
fn default_name(kind: &SessionKind) -> String {
    match kind {
        SessionKind::Claude => "claude".into(),
        SessionKind::Gemini => "gemini".into(),
        SessionKind::Zsh => "zsh".into(),
        SessionKind::Other(name) => name.clone(),
    }
}

/// 位置提示。Terminal.app 的原生分頁在 AppleScript 中各自是一個視窗，分頁序號永遠是 1，不顯示。
fn location_hint(d: &DiscoveredSession) -> String {
    match d.key {
        SessionKey::Iterm2 { .. } => format!("視窗 {} · 分頁 {}", d.window_index, d.tab_index),
        SessionKey::TerminalApp { .. } => format!("視窗 {}", d.window_index),
    }
}

/// 回寫存活節點的最後已知 tty、cwd、類型，並清掉沒有標籤且已不在登錄中的紀錄，
/// 避免每次 iTerm2 重啟後的舊 ID 無限累積。有任何變動時回傳 `true`。
fn sync_config(nodes: &[SessionNode], config: &mut CueConfig) -> bool {
    let mut changed = false;

    for node in nodes.iter().filter(|n| n.alive) {
        let meta = config.nodes.entry(node.id.clone()).or_insert_with(|| {
            changed = true;
            NodeMeta::default()
        });
        changed |= replace(&mut meta.last_tty, Some(node.tty.clone()));
        if node.cwd.is_some() {
            changed |= replace(&mut meta.last_cwd, node.cwd.clone());
        }
        changed |= replace(&mut meta.last_kind, Some(node.kind.clone()));
    }

    let known: HashSet<&str> = nodes.iter().map(|n| n.id.as_str()).collect();
    let before = config.nodes.len();
    config.nodes.retain(|id, meta| meta.label.is_some() || known.contains(id.as_str()));
    changed |= config.nodes.len() != before;

    // 終端機重新啟動後身分不會再出現，忽略清單只保留仍認得的節點，避免無限累積。
    let before = config.ignored.len();
    config.ignored.retain(|id| known.contains(id.as_str()));
    changed | (config.ignored.len() != before)
}

fn replace<T: PartialEq>(slot: &mut T, value: T) -> bool {
    if *slot == value {
        false
    } else {
        *slot = value;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Workspace;
    use crate::model::Bounds;
    use std::path::Path;

    // 不存在的路徑：realpath 失敗時退回字面路徑，可直接以字面前綴測試歸屬。
    const WS_A: &str = "/cue-registry-test/proj-a";
    const WS_B: &str = "/cue-registry-test/proj-b";
    const HOME: &str = "/cue-registry-test/home";

    fn iterm(id: &str, tty: &str, window_index: u32, tab_index: u32) -> DiscoveredSession {
        DiscoveredSession {
            key: SessionKey::Iterm2 { unique_id: id.into() },
            tty: tty.into(),
            name: String::new(),
            window_id: 100 + i64::from(window_index),
            window_index,
            window_bounds: Bounds::default(),
            tab_index,
        }
    }

    fn terminal(window_id: WindowId, tty: &str, window_index: u32) -> DiscoveredSession {
        DiscoveredSession {
            key: SessionKey::TerminalApp { window_id, tty: tty.into() },
            tty: tty.into(),
            name: String::new(),
            window_id,
            window_index,
            window_bounds: Bounds::default(),
            tab_index: 1,
        }
    }

    /// 一輪探索的程序資訊：tty → (pid, 類型, cwd)。
    #[derive(Default)]
    struct Procs {
        fg: HashMap<String, Foreground>,
        cwds: HashMap<i32, PathBuf>,
    }

    impl Procs {
        fn with(mut self, tty: &str, pid: i32, kind: SessionKind, cwd: Option<&str>) -> Self {
            self.fg.insert(tty.into(), Foreground { pid, kind });
            if let Some(cwd) = cwd {
                self.cwds.insert(pid, PathBuf::from(cwd));
            }
            self
        }
    }

    fn config() -> CueConfig {
        CueConfig {
            workspaces: vec![
                Workspace::new("a".into(), PathBuf::from(WS_A)),
                Workspace::new("b".into(), PathBuf::from(WS_B)),
            ],
            ..CueConfig::default()
        }
    }

    fn roots(config: &CueConfig) -> WorkspaceRoots<String> {
        let list: Vec<(String, PathBuf)> =
            config.workspaces.iter().map(|w| (w.id.clone(), w.path.clone())).collect();
        WorkspaceRoots::new(&list)
    }

    fn merge(reg: &mut Registry, cfg: &mut CueConfig, discovered: &[DiscoveredSession], procs: &Procs) -> MergeOutcome {
        let roots = roots(cfg);
        reg.merge(discovered, &procs.fg, &procs.cwds, &roots, cfg)
    }

    fn node<'a>(reg: &'a Registry, id: &str) -> &'a SessionNode {
        reg.get(id).unwrap_or_else(|| panic!("找不到節點 {id}"))
    }

    #[test]
    fn new_sessions_are_idle_attributed_and_named() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default()
            .with("ttys001", 11, SessionKind::Claude, Some(&format!("{WS_A}/src")))
            .with("ttys002", 12, SessionKind::Zsh, Some(HOME));
        let out = merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 2), iterm("B", "ttys002", 2, 1)], &procs);

        assert!(out.nodes_changed);
        let a = node(&reg, "iterm2:A");
        assert_eq!(a.status, Status::Idle);
        assert!(a.alive);
        assert_eq!(a.kind, SessionKind::Claude);
        assert_eq!(a.workspace_id.as_deref(), Some("a"));
        assert_eq!(a.default_name, "claude");
        assert_eq!(a.name(), "claude");
        assert_eq!(a.location_hint, "視窗 1 · 分頁 2");
        assert_eq!(a.cwd.as_deref(), Some(Path::new(&format!("{WS_A}/src"))));

        let b = node(&reg, "iterm2:B");
        assert_eq!(b.workspace_id, None);
        assert_eq!(b.default_name, "zsh");
        assert_eq!(reg.nodes().iter().map(|n| n.id.as_str()).collect::<Vec<_>>(), ["iterm2:A", "iterm2:B"]);
    }

    #[test]
    fn terminal_app_hint_shows_window_only() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default().with("ttys005", 15, SessionKind::Other("vim".into()), Some(WS_B));
        merge(&mut reg, &mut cfg, &[terminal(4242, "ttys005", 3)], &procs);

        let n = node(&reg, "terminal:4242:ttys005");
        assert_eq!(n.location_hint, "視窗 3");
        assert_eq!(n.default_name, "vim");
        assert_eq!(n.workspace_id.as_deref(), Some("b"));
    }

    #[test]
    fn existing_node_updates_fields_and_unchanged_round_reports_no_change() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let zsh = Procs::default().with("ttys001", 11, SessionKind::Zsh, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &zsh);

        let again = merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &zsh);
        assert_eq!(again, MergeOutcome::default());

        // 視窗前後順序改變、前景改為 claude
        let claude = Procs::default().with("ttys001", 20, SessionKind::Claude, Some(WS_A));
        let out = merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 2, 3)], &claude);
        assert!(out.nodes_changed);
        let a = node(&reg, "iterm2:A");
        assert_eq!(a.kind, SessionKind::Claude);
        assert_eq!(a.default_name, "claude");
        assert_eq!(a.location_hint, "視窗 2 · 分頁 3");
        assert_eq!(reg.nodes().len(), 1);
    }

    #[test]
    fn vanished_node_is_removed_with_its_config_record() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default()
            .with("ttys001", 11, SessionKind::Claude, Some(WS_A))
            .with("ttys002", 12, SessionKind::Zsh, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1), iterm("B", "ttys002", 1, 2)], &procs);
        cfg.nodes.get_mut("iterm2:A").unwrap().label = Some("前端".into());
        cfg.ignored = vec!["iterm2:A".into()];
        reg.record_focus(101);

        let out = merge(&mut reg, &mut cfg, &[iterm("B", "ttys002", 1, 1)], &procs);
        assert!(out.nodes_changed);
        assert!(out.config_changed);
        assert!(reg.get("iterm2:A").is_none());
        assert!(!cfg.nodes.contains_key("iterm2:A"), "名稱一併刪除");
        assert!(cfg.ignored.is_empty());
        assert_eq!(node(&reg, "iterm2:B").location_hint, "視窗 1 · 分頁 1");
        assert!(reg.focus_history().contains_key(&101), "視窗仍有其他分頁時保留聚焦紀錄");
    }

    #[test]
    fn terminal_not_running_removes_every_node() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default()
            .with("ttys001", 11, SessionKind::Claude, Some(WS_A))
            .with("ttys002", 12, SessionKind::Zsh, Some(WS_B));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1), iterm("B", "ttys002", 2, 1)], &procs);
        reg.record_focus(101);

        let out = merge(&mut reg, &mut cfg, &[], &procs);
        assert!(out.nodes_changed);
        assert!(reg.nodes().is_empty());
        assert!(cfg.nodes.is_empty());
        assert!(reg.focus_history().is_empty());
    }

    #[test]
    fn hook_statuses_survive_discovery_rounds() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default().with("ttys001", 11, SessionKind::Claude, Some(WS_A));
        let found = [iterm("A", "ttys001", 1, 1)];
        merge(&mut reg, &mut cfg, &found, &procs);

        for status in [Status::Running, Status::Waiting, Status::Done] {
            reg.nodes[0].status = status;
            let out = merge(&mut reg, &mut cfg, &found, &procs);
            assert!(!out.nodes_changed);
            assert_eq!(reg.nodes[0].status, status);
        }
    }

    #[test]
    fn iterm2_restart_removes_old_nodes_and_claims_new_ids() {
        let mut reg = Registry::new();
        let mut cfg = config();
        cfg.nodes.insert("iterm2:OLD1".into(), NodeMeta { label: Some("前端".into()), ..NodeMeta::default() });
        let before = Procs::default()
            .with("ttys001", 11, SessionKind::Claude, Some(WS_A))
            .with("ttys002", 12, SessionKind::Zsh, Some(WS_B));
        merge(&mut reg, &mut cfg, &[iterm("OLD1", "ttys001", 1, 1), iterm("OLD2", "ttys002", 1, 2)], &before);

        // 重啟後 tty 剛好沿用，仍不得對應到舊節點。
        let after = Procs::default()
            .with("ttys001", 31, SessionKind::Claude, Some(WS_A))
            .with("ttys002", 32, SessionKind::Zsh, Some(WS_B));
        merge(&mut reg, &mut cfg, &[iterm("NEW1", "ttys001", 1, 1), iterm("NEW2", "ttys002", 1, 2)], &after);

        assert_eq!(reg.nodes().len(), 2);
        for old in ["iterm2:OLD1", "iterm2:OLD2"] {
            assert!(reg.get(old).is_none());
            assert!(!cfg.nodes.contains_key(old));
        }
        let new1 = node(&reg, "iterm2:NEW1");
        assert_eq!(new1.status, Status::Idle);
        assert_eq!(new1.workspace_id.as_deref(), Some("a"));
        assert_eq!(new1.label, None, "標籤不跨 ID 沿用");
        assert_eq!(node(&reg, "iterm2:NEW2").workspace_id.as_deref(), Some("b"));
    }

    #[test]
    fn cd_changes_attribution_and_falls_back_to_unclassified() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let found = [iterm("A", "ttys001", 1, 1)];
        let mut at = |cwd: &str| {
            let procs = Procs::default().with("ttys001", 11, SessionKind::Zsh, Some(cwd));
            merge(&mut reg, &mut cfg, &found, &procs);
            reg.nodes[0].workspace_id.clone()
        };

        assert_eq!(at(HOME), None);
        assert_eq!(at(&format!("{WS_A}/deep/dir")).as_deref(), Some("a"));
        assert_eq!(at(WS_B).as_deref(), Some("b"));
        assert_eq!(at("/cue-registry-test"), None);
    }

    #[test]
    fn missing_process_info_keeps_previous_values() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let found = [iterm("A", "ttys001", 1, 1)];
        let procs = Procs::default().with("ttys001", 11, SessionKind::Claude, Some(WS_A));
        merge(&mut reg, &mut cfg, &found, &procs);

        // 前景程式與 cwd 都暫時查不到
        let out = merge(&mut reg, &mut cfg, &found, &Procs::default());
        assert!(!out.nodes_changed);
        let a = node(&reg, "iterm2:A");
        assert_eq!(a.kind, SessionKind::Claude);
        assert_eq!(a.workspace_id.as_deref(), Some("a"));

        // 新節點查不到程序資訊：類型預設 zsh、未歸類
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1), iterm("B", "ttys009", 1, 2)], &procs);
        let b = node(&reg, "iterm2:B");
        assert_eq!(b.kind, SessionKind::Zsh);
        assert_eq!(b.workspace_id, None);
        assert_eq!(b.cwd, None);
    }

    #[test]
    fn label_is_restored_from_config() {
        let mut reg = Registry::new();
        let mut cfg = config();
        cfg.nodes.insert(
            "iterm2:A".into(),
            NodeMeta { label: Some("後端 API".into()), last_kind: Some(SessionKind::Gemini), ..NodeMeta::default() },
        );
        cfg.nodes.insert("iterm2:B".into(), NodeMeta { label: Some("  ".into()), ..NodeMeta::default() });

        // A 的前景程式暫時查不到：類型取設定檔最後已知值
        let procs = Procs::default().with("ttys002", 12, SessionKind::Zsh, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1), iterm("B", "ttys002", 1, 2)], &procs);

        let a = node(&reg, "iterm2:A");
        assert_eq!(a.label.as_deref(), Some("後端 API"));
        assert_eq!(a.name(), "後端 API");
        assert_eq!(a.kind, SessionKind::Gemini);
        assert_eq!(a.default_name, "gemini");
        assert_eq!(node(&reg, "iterm2:B").label, None, "空白標籤視為沒有標籤");
    }

    #[test]
    fn ignored_unclassified_nodes_are_hidden() {
        let mut reg = Registry::new();
        let mut cfg = config();
        cfg.ignored = vec!["iterm2:B".into(), "iterm2:C".into()];
        let procs = Procs::default()
            .with("ttys001", 11, SessionKind::Zsh, Some(HOME))
            .with("ttys002", 12, SessionKind::Zsh, Some(HOME))
            .with("ttys003", 13, SessionKind::Zsh, Some(WS_A));
        merge(
            &mut reg,
            &mut cfg,
            &[iterm("A", "ttys001", 1, 1), iterm("B", "ttys002", 1, 2), iterm("C", "ttys003", 1, 3)],
            &procs,
        );

        let ids: Vec<&str> = reg.unclassified(&cfg.ignored).map(|n| n.id.as_str()).collect();
        assert_eq!(ids, ["iterm2:A"]);
        // 被忽略的節點進入工作區後照常顯示
        let ws: Vec<&str> = reg.in_workspace("a").map(|n| n.id.as_str()).collect();
        assert_eq!(ws, ["iterm2:C"]);

        // 已結束的未歸類節點不列入未歸類區
        merge(&mut reg, &mut cfg, &[iterm("B", "ttys002", 1, 2), iterm("C", "ttys003", 1, 3)], &procs);
        assert_eq!(reg.unclassified(&cfg.ignored).count(), 0);
    }

    #[test]
    fn config_nodes_are_written_back_only_on_change() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let found = [iterm("A", "ttys001", 1, 1)];
        let procs = Procs::default().with("ttys001", 11, SessionKind::Claude, Some(WS_A));

        let out = merge(&mut reg, &mut cfg, &found, &procs);
        assert!(out.config_changed);
        let meta = &cfg.nodes["iterm2:A"];
        assert_eq!(meta.last_tty.as_deref(), Some("ttys001"));
        assert_eq!(meta.last_cwd.as_deref(), Some(Path::new(WS_A)));
        assert_eq!(meta.last_kind, Some(SessionKind::Claude));

        assert!(!merge(&mut reg, &mut cfg, &found, &procs).config_changed);

        // cwd 取不到時不覆寫最後已知 cwd
        assert!(!merge(&mut reg, &mut cfg, &found, &Procs::default()).config_changed);
        assert_eq!(cfg.nodes["iterm2:A"].last_cwd.as_deref(), Some(Path::new(WS_A)));

        let moved = Procs::default().with("ttys001", 11, SessionKind::Zsh, Some(WS_B));
        assert!(merge(&mut reg, &mut cfg, &found, &moved).config_changed);
        assert_eq!(cfg.nodes["iterm2:A"].last_cwd.as_deref(), Some(Path::new(WS_B)));
        assert_eq!(cfg.nodes["iterm2:A"].last_kind, Some(SessionKind::Zsh));
    }

    #[test]
    fn stale_unlabeled_config_nodes_are_pruned() {
        let mut reg = Registry::new();
        let mut cfg = config();
        cfg.nodes.insert("iterm2:GONE".into(), NodeMeta { last_tty: Some("ttys009".into()), ..NodeMeta::default() });
        cfg.nodes.insert("iterm2:NAMED".into(), NodeMeta { label: Some("保留".into()), ..NodeMeta::default() });
        let procs = Procs::default().with("ttys001", 11, SessionKind::Zsh, Some(WS_A));

        let out = merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &procs);
        assert!(out.config_changed);
        assert!(!cfg.nodes.contains_key("iterm2:GONE"));
        assert!(cfg.nodes.contains_key("iterm2:NAMED"));
        assert!(cfg.nodes.contains_key("iterm2:A"));
    }

    #[test]
    fn ignored_ids_are_pruned_once_unknown() {
        let mut reg = Registry::new();
        let mut cfg = config();
        cfg.ignored = vec!["iterm2:A".into(), "iterm2:OLD".into()];
        let procs = Procs::default().with("ttys001", 11, SessionKind::Zsh, Some(HOME));

        assert!(merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &procs).config_changed);
        assert_eq!(cfg.ignored, ["iterm2:A"]);

        // 工作階段關掉後一併清掉
        assert!(merge(&mut reg, &mut cfg, &[], &procs).config_changed);
        assert!(cfg.ignored.is_empty());
    }

    #[test]
    fn reattribute_applies_new_workspace_roots_immediately() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default().with("ttys001", 11, SessionKind::Zsh, Some(HOME));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &procs);
        assert_eq!(reg.unclassified(&cfg.ignored).count(), 1);

        cfg.workspaces.push(Workspace::new("home".into(), PathBuf::from(HOME)));
        reg.reattribute(&roots(&cfg));
        assert_eq!(node(&reg, "iterm2:A").workspace_id.as_deref(), Some("home"));
        assert_eq!(reg.unclassified(&cfg.ignored).count(), 0);

        cfg.workspaces.retain(|w| w.id != "home");
        reg.reattribute(&roots(&cfg));
        assert_eq!(node(&reg, "iterm2:A").workspace_id, None);
    }

    #[test]
    fn node_serializes_camel_case_without_key() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default().with("ttys001", 11, SessionKind::Claude, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &procs);

        let v = serde_json::to_value(&reg.nodes()[0]).unwrap();
        assert_eq!(v["id"], "iterm2:A");
        assert_eq!(v["workspaceId"], "a");
        assert_eq!(v["defaultName"], "claude");
        assert_eq!(v["locationHint"], "視窗 1 · 分頁 1");
        assert_eq!(v["status"], "idle");
        assert!(v.get("key").is_none());
        assert!(v.get("windowIndex").is_none());
    }

    #[test]
    fn focus_history_drops_closed_windows() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default()
            .with("ttys001", 11, SessionKind::Zsh, Some(WS_A))
            .with("ttys002", 12, SessionKind::Zsh, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1), iterm("B", "ttys002", 2, 1)], &procs);
        reg.record_focus(101);
        reg.record_focus(102);

        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &procs);
        assert!(reg.focus_history().contains_key(&101));
        assert!(!reg.focus_history().contains_key(&102));
    }

    fn extra(cli_session_id: Option<&str>, transcript_path: Option<&str>) -> HookExtra {
        HookExtra {
            cli_session_id: cli_session_id.map(str::to_string),
            transcript_path: transcript_path.map(str::to_string),
        }
    }

    #[test]
    fn hook_status_updates_alive_node_with_matching_tty() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default()
            .with("ttys001", 11, SessionKind::Claude, Some(WS_A))
            .with("ttys002", 12, SessionKind::Zsh, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1), iterm("B", "ttys002", 1, 2)], &procs);

        let updates = reg.set_status_by_tty("ttys001", Status::Waiting, extra(Some("s1"), Some("/t/a.jsonl")));
        assert_eq!(
            updates,
            vec![StatusUpdate {
                session_id: "iterm2:A".into(),
                status: Status::Waiting,
                revision: 1,
                previous: Status::Idle
            }]
        );
        let a = node(&reg, "iterm2:A");
        assert_eq!(a.status, Status::Waiting);
        assert_eq!(a.hook, extra(Some("s1"), Some("/t/a.jsonl")));
        assert_eq!(node(&reg, "iterm2:B").status, Status::Idle);

        // 沒帶附帶欄位的訊息不清掉先前的值。
        reg.set_status_by_tty("ttys001", Status::Done, HookExtra::default());
        assert_eq!(node(&reg, "iterm2:A").hook, extra(Some("s1"), Some("/t/a.jsonl")));
    }

    #[test]
    fn only_a_transition_into_done_counts_as_became_done() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default().with("ttys001", 11, SessionKind::Claude, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &procs);

        let waiting = reg.set_status_by_tty("ttys001", Status::Waiting, HookExtra::default());
        assert!(!waiting[0].became_done());
        let done = reg.set_status_by_tty("ttys001", Status::Done, HookExtra::default());
        assert_eq!(done[0].previous, Status::Waiting);
        assert!(done[0].became_done());
        let repeated = reg.set_status_by_tty("ttys001", Status::Done, HookExtra::default());
        assert!(!repeated[0].became_done(), "重複回報 Done 不算轉變");
        assert!(!reg.acknowledge_done("iterm2:A").unwrap().became_done());
    }

    #[test]
    fn waiting_count_follows_status_changes_and_closed_sessions() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default()
            .with("ttys001", 11, SessionKind::Claude, Some(WS_A))
            .with("ttys002", 12, SessionKind::Gemini, Some(WS_B));
        let both = [iterm("A", "ttys001", 1, 1), iterm("B", "ttys002", 1, 2)];
        merge(&mut reg, &mut cfg, &both, &procs);
        assert_eq!(reg.waiting_count(), 0);

        reg.set_status_by_tty("ttys001", Status::Waiting, HookExtra::default());
        reg.set_status_by_tty("ttys002", Status::Waiting, HookExtra::default());
        assert_eq!(reg.waiting_count(), 2);

        reg.set_status_by_tty("ttys001", Status::Running, HookExtra::default());
        assert_eq!(reg.waiting_count(), 1);

        // 等待中的分頁被關掉，節點移除後不再計入。
        merge(&mut reg, &mut cfg, &both[..1], &procs);
        assert_eq!(reg.waiting_count(), 0);
    }

    #[test]
    fn hook_status_survives_next_discovery_round() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default().with("ttys001", 11, SessionKind::Claude, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &procs);
        reg.set_status_by_tty("ttys001", Status::Running, HookExtra::default());

        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &procs);
        assert_eq!(node(&reg, "iterm2:A").status, Status::Running);
    }

    #[test]
    fn hook_status_for_unknown_tty_or_closed_session_is_dropped() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default().with("ttys001", 11, SessionKind::Claude, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &procs);
        reg.set_status_by_tty("ttys001", Status::Running, extra(Some("s1"), None));

        assert!(reg.set_status_by_tty("ttys009", Status::Running, HookExtra::default()).is_empty());

        merge(&mut reg, &mut cfg, &[], &procs);
        assert!(reg.set_status_by_tty("ttys001", Status::Waiting, HookExtra::default()).is_empty());
        assert!(reg.nodes().is_empty());
    }

    #[test]
    fn hook_cannot_set_exited() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default().with("ttys001", 11, SessionKind::Claude, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &procs);

        assert!(reg.set_status_by_tty("ttys001", Status::Exited, HookExtra::default()).is_empty());
        let a = node(&reg, "iterm2:A");
        assert!(a.alive);
        assert_eq!(a.status, Status::Idle);
    }

    #[test]
    fn duplicate_tty_updates_every_matching_node() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default().with("ttys001", 11, SessionKind::Claude, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1), iterm("B", "ttys001", 1, 2)], &procs);

        let updates = reg.set_status_by_tty("ttys001", Status::Done, HookExtra::default());
        assert_eq!(updates.len(), 2);
    }

    #[test]
    fn acknowledging_done_returns_to_idle_only_from_done() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default().with("ttys001", 11, SessionKind::Claude, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &procs);

        reg.set_status_by_tty("ttys001", Status::Waiting, HookExtra::default());
        assert_eq!(reg.acknowledge_done("iterm2:A"), None);
        assert_eq!(node(&reg, "iterm2:A").status, Status::Waiting);

        reg.set_status_by_tty("ttys001", Status::Done, HookExtra::default());
        assert_eq!(
            reg.acknowledge_done("iterm2:A"),
            Some(StatusUpdate {
                session_id: "iterm2:A".into(),
                status: Status::Idle,
                revision: 3,
                previous: Status::Done
            })
        );
        assert_eq!(node(&reg, "iterm2:A").status, Status::Idle);
        assert_eq!(reg.acknowledge_done("iterm2:NOPE"), None);
    }

    #[test]
    fn status_revision_advances_only_on_actual_changes() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default().with("ttys001", 11, SessionKind::Claude, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1), iterm("B", "ttys001", 1, 2)], &procs);
        assert_eq!(reg.status_revision(), 0);

        // 同一則 Hook 更新的多個節點共用一個版本號。
        let updates = reg.set_status_by_tty("ttys001", Status::Done, HookExtra::default());
        assert!(updates.iter().all(|u| u.revision == 1));
        assert_eq!(reg.status_revision(), 1);

        assert!(reg.set_status_by_tty("ttys009", Status::Running, HookExtra::default()).is_empty());
        assert_eq!(reg.acknowledge_done("iterm2:NOPE"), None);
        assert_eq!(reg.status_revision(), 1);

        assert_eq!(reg.acknowledge_done("iterm2:A").map(|u| u.revision), Some(2));
        assert_eq!(reg.status_revision(), 2);
    }

    #[test]
    fn clear_keeps_status_revision() {
        let mut reg = Registry::new();
        let mut cfg = config();
        let procs = Procs::default().with("ttys001", 11, SessionKind::Claude, Some(WS_A));
        merge(&mut reg, &mut cfg, &[iterm("A", "ttys001", 1, 1)], &procs);
        reg.record_focus(101);
        reg.set_status_by_tty("ttys001", Status::Running, HookExtra::default());

        reg.clear();
        assert!(reg.nodes().is_empty());
        assert!(reg.focus_history().is_empty());
        assert_eq!(reg.status_revision(), 1);
    }
}
