//! 以 iTerm2 API 搬動單一分頁，這是 AppleScript 做不到的。
//!
//! 每次操作各自連線、用完即斷。使用者須在 iTerm2 開啟 Python API；不需要安裝 Python。

use std::time::Duration;

use crate::error::CueError;

mod conn;
mod proto;

use conn::{Connection, Credentials};
use proto::{ArrangeTabs, Call, Empty, Pane, PaneGroup, PaneOrGroup, Request, Response, Tab, TabScope, Window, WindowTabs};

/// 連線與搬動分頁的總時限，不含申請憑證。
const TIMEOUT: Duration = Duration::from_secs(10);

const UNEXPECTED: CueError = CueError::TabControl("iTerm2 無法完成這個操作");

/// 使用者是否已在 iTerm2 開啟 Python API。
pub fn is_enabled() -> bool {
    conn::socket_path().is_some_and(|path| path.exists())
}

/// 把 `sessions` 所在的分頁依序併入 `target` 所在的視窗，排在該視窗原有分頁之後；回傳搬動的分頁數。
/// 已關閉的工作階段略過。會阻塞。
pub fn merge_tabs(target: &str, sessions: &[&str]) -> Result<usize, CueError> {
    run(async |connection| {
        let windows = list_windows(connection).await?;
        let Some((assignment, moved)) = merge_plan(&windows, target, sessions) else {
            return Err(CueError::ObjectNotFound);
        };
        if moved == 0 {
            return Ok(0);
        }
        match connection.send(Request::ArrangeTabs(ArrangeTabs { windows: vec![assignment] })).await? {
            Response::TabsArranged(result) if result.status.unwrap_or_default() == 0 => Ok(moved),
            _ => Err(UNEXPECTED),
        }
    })
}

/// 把工作階段所在的分頁移到新視窗；視窗只有這個分頁時不動。會阻塞。
pub fn detach_tab(session: &str) -> Result<(), CueError> {
    run(async |connection| {
        let windows = list_windows(connection).await?;
        let (window, tab) = find_tab(&windows, session).ok_or(CueError::ObjectNotFound)?;
        if window.tabs.len() < 2 {
            return Ok(());
        }
        let call = Call {
            tab: Some(TabScope { tab_id: tab.id.clone() }),
            function: Some("iterm2.move_tab_to_window()".into()),
        };
        match connection.send(Request::Call(call)).await? {
            Response::Called(result) if result.success.is_some() => Ok(()),
            _ => Err(UNEXPECTED),
        }
    })
}

fn run<T>(operation: impl AsyncFnOnce(&mut Connection) -> Result<T, CueError>) -> Result<T, CueError> {
    let credentials = Credentials::request()?;
    tauri::async_runtime::block_on(async {
        let work = async {
            let mut connection = Connection::open(credentials).await?;
            operation(&mut connection).await
        };
        tokio::time::timeout(TIMEOUT, work).await.map_err(|_| CueError::Timeout)?
    })
}

async fn list_windows(connection: &mut Connection) -> Result<Vec<Window>, CueError> {
    match connection.send(Request::ListWindows(Empty {})).await? {
        Response::Windows(list) => Ok(list.windows),
        _ => Err(UNEXPECTED),
    }
}

/// 合併後目標視窗的分頁順序，與從其他視窗搬來的分頁數；找不到 `target` 時為 `None`。
fn merge_plan(windows: &[Window], target: &str, sessions: &[&str]) -> Option<(WindowTabs, usize)> {
    let (window, _) = find_tab(windows, target)?;
    let mut tab_ids: Vec<String> = window.tabs.iter().filter_map(|tab| tab.id.clone()).collect();
    let existing = tab_ids.len();
    for tab_id in sessions.iter().filter_map(|session| find_tab(windows, session)?.1.id.clone()) {
        // 同一分頁的分割窗格會指向同一個分頁。
        if !tab_ids.contains(&tab_id) {
            tab_ids.push(tab_id);
        }
    }
    let moved = tab_ids.len() - existing;
    Some((WindowTabs { window_id: window.id.clone(), tab_ids }, moved))
}

fn find_tab<'a>(windows: &'a [Window], session: &str) -> Option<(&'a Window, &'a Tab)> {
    windows
        .iter()
        .flat_map(|window| window.tabs.iter().map(move |tab| (window, tab)))
        .find(|(_, tab)| tab_contains(tab, session))
}

fn tab_contains(tab: &Tab, session: &str) -> bool {
    let is_session = |pane: &Pane| pane.unique_id.as_deref() == Some(session);
    tab.hidden_panes.iter().any(is_session) || tab.panes.as_ref().is_some_and(|group| group_contains(group, session))
}

fn group_contains(group: &PaneGroup, session: &str) -> bool {
    group.children.iter().any(|slot| match &slot.content {
        Some(PaneOrGroup::Pane(pane)) => pane.unique_id.as_deref() == Some(session),
        Some(PaneOrGroup::Group(group)) => group_contains(group, session),
        None => false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use prost::Message;
    use proto::{Incoming, Outgoing, PaneSlot};

    fn pane(id: &str) -> PaneSlot {
        PaneSlot { content: Some(PaneOrGroup::Pane(Pane { unique_id: Some(id.into()) })) }
    }

    fn tab(id: &str, children: Vec<PaneSlot>) -> Tab {
        Tab { id: Some(id.into()), panes: Some(PaneGroup { children }), hidden_panes: Vec::new() }
    }

    fn window(id: &str, tabs: Vec<Tab>) -> Window {
        Window { id: Some(id.into()), tabs }
    }

    #[test]
    fn merges_other_tabs_after_existing_ones() {
        let split = PaneSlot { content: Some(PaneOrGroup::Group(PaneGroup { children: vec![pane("C"), pane("D")] })) };
        let windows = [
            window("w1", vec![tab("1", vec![pane("A")]), tab("2", vec![pane("B")])]),
            window("w2", vec![tab("3", vec![split])]),
            window("w3", vec![tab("4", vec![pane("E")])]),
        ];
        let (plan, moved) = merge_plan(&windows, "B", &["A", "B", "E", "C", "D", "closed"]).unwrap();
        assert_eq!(plan.window_id.as_deref(), Some("w1"));
        assert_eq!(plan.tab_ids, ["1", "2", "4", "3"]);
        assert_eq!(moved, 2);
        assert!(merge_plan(&windows, "closed", &["A"]).is_none());
    }

    #[test]
    fn finds_panes_hidden_by_a_maximized_one() {
        let mut maximized = tab("1", vec![pane("A")]);
        maximized.hidden_panes = vec![Pane { unique_id: Some("B".into()) }];
        assert!(find_tab(&[window("w1", vec![maximized])], "B").is_some());
    }

    /// 欄位編號是與 iTerm2 互通的依據，以手工組出的位元組核對。
    #[test]
    fn matches_wire_format() {
        let request = Outgoing {
            id: Some(7),
            request: Some(Request::ArrangeTabs(ArrangeTabs {
                windows: vec![WindowTabs { window_id: Some("w".into()), tab_ids: vec!["t".into()] }],
            })),
        };
        // 125 << 3 | 2 = 1002 → EA 07
        assert_eq!(request.encode_to_vec(), b"\x08\x07\xEA\x07\x08\x1A\x06\x0A\x01w\x12\x01t");

        // 106 << 3 | 2 = 850 → D2 06；視窗內含未使用的欄位 4（number）。
        let reply = Incoming::decode(&b"\x08\x07\xD2\x06\x07\x0A\x05\x12\x01w\x20\x03"[..]).unwrap();
        assert_eq!(reply.id, Some(7));
        assert_eq!(reply.response, Some(Response::Windows(proto::WindowList { windows: vec![window("w", vec![])] })));
    }

    /// 本機手動：`cargo test -- --ignored iterm2_api_local --nocapture`
    /// 開三個測試視窗，合併成一個視窗的三個分頁，再抽出一個；只動測試視窗，結束後關閉它們。
    #[test]
    #[ignore = "操作本機 iTerm2"]
    fn iterm2_api_local() {
        use crate::model::SessionKey;
        use crate::shell::SessionKindToCreate;
        use crate::terminal::{iterm2::ITerm2Backend, CreateSpec, OpenMode, TerminalBackend};

        let backend = ITerm2Backend::new();
        let dir = tempfile::tempdir().unwrap();
        let spec = CreateSpec {
            workspace_path: dir.path().to_owned(),
            kind: SessionKindToCreate::Zsh,
            label: None,
            mode: OpenMode::NewWindow,
            target_window: None,
        };
        let keys: Vec<SessionKey> = (0..3).map(|_| backend.create(&spec).expect("建立失敗").key).collect();
        let ids: Vec<&str> = keys
            .iter()
            .map(|key| match key {
                SessionKey::Iterm2 { unique_id } => unique_id.as_str(),
                SessionKey::TerminalApp { .. } => unreachable!(),
            })
            .collect();
        let windows = || -> Vec<i64> {
            let sessions = backend.discover().expect("探索失敗");
            keys.iter().map(|key| sessions.iter().find(|s| s.key == *key).expect("工作階段不見了").window_id).collect()
        };

        let merged = merge_tabs(ids[0], &ids);
        let after_merge = windows();
        let detached = detach_tab(ids[1]);
        let after_detach = windows();
        // 先關閉再檢查，檢查失敗時也不會留下測試視窗。
        for key in &keys {
            backend.close(key).expect("關閉失敗");
        }

        println!("合併 {merged:?} {after_merge:?}；抽出 {detached:?} {after_detach:?}");
        assert_eq!(merged, Ok(2));
        assert!(after_merge.iter().all(|w| *w == after_merge[0]), "應在同一個視窗");
        assert_eq!(detached, Ok(()));
        assert_eq!(after_detach[0], after_detach[2]);
        assert_ne!(after_detach[0], after_detach[1], "應在自己的視窗");
    }
}
