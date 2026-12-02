//! macOS 原生通知：工作階段轉為 `Done`、通知開關開啟、且 Cue 不在前景時提醒；點擊通知即聚焦該工作階段。
//!
//! - `Waiting` 不發送通知，只亮燈。
//! - 發送通知不搶焦點：不帶起 Cue 或終端機，也不切換工作階段；只有使用者點擊通知才聚焦。
//! - 外掛無法撤回已顯示的通知，聚焦或狀態改變後舊通知仍會留在通知中心，點擊時照常聚焦（節點已關閉則忽略）。
//! - 開發模式下通知以 Terminal.app 的身分送出，點擊會帶起 Terminal.app；點擊聚焦只能用打包後的 App 測試。
//! - Dock 徽章顯示 `Waiting` 的工作階段數；只改數字，不改變焦點、不彈跳 Dock 圖示。

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use serde_json::Value;
use tauri::plugin::PermissionState;
use tauri::{AppHandle, Manager};
use tauri_plugin_notification::{ActionPerformed, NotificationExt};

use crate::commands;
use crate::registry::StatusUpdate;
use crate::state::{lock, AppState};
use crate::window_state::MAIN_WINDOW;

/// 通知 `extra` 中存放工作階段 id 的鍵。
const SESSION_ID_KEY: &str = "sessionId";
/// 外掛回報「點擊通知本身」的動作 id。
const TAP_ACTION: &str = "tap";
/// 未歸類工作階段的通知標題。
const UNCLASSIFIED_TITLE: &str = "未歸類";

/// 是否已請求過通知授權；使用者拒絕後不再重複詢問。
static PERMISSION_REQUESTED: AtomicBool = AtomicBool::new(false);
/// 目前 Dock 徽章上的數字（0 為沒有徽章）；數字沒變時不重設。
static BADGE_COUNT: AtomicUsize = AtomicUsize::new(0);

/// 註冊通知點擊的處理。需在送出第一則通知前呼叫：沒有註冊時外掛不追蹤點擊。
pub fn init(app: &AppHandle) {
    let handle = app.clone();
    if let Err(e) = app.notification().on_action(move |performed| handle_action(&handle, performed)) {
        eprintln!("[cue] 無法註冊通知點擊處理：{e}");
    }
}

/// 對這批狀態變動中「轉為 `Done`」的工作階段發送通知。
pub fn notify_done(app: &AppHandle, updates: &[StatusUpdate]) {
    let done: Vec<&str> = updates.iter().filter(|u| u.became_done()).map(|u| u.session_id.as_str()).collect();
    if done.is_empty() || app_is_frontmost(app) {
        return;
    }
    let state = app.state::<AppState>();
    if !lock(&state.config).ui_prefs().notifications_enabled {
        return;
    }
    // 先取節點資訊再取工作區名稱，兩把鎖不同時持有。
    let sessions: Vec<(String, Option<String>, String)> = {
        let registry = lock(&state.registry);
        done.iter()
            .filter_map(|id| registry.get(id))
            .map(|node| (node.id.clone(), node.workspace_id.clone(), node.name().to_owned()))
            .collect()
    };
    if sessions.is_empty() || !permitted(app) {
        return;
    }
    let config = lock(&state.config);
    for (session_id, workspace_id, name) in sessions {
        let workspace_name = workspace_id
            .as_deref()
            .and_then(|id| config.workspaces.iter().find(|w| w.id == id))
            .map(|w| w.name.as_str());
        let (title, body) = notice_text(workspace_name, &name);
        let result = app.notification().builder().title(title).body(body).extra(SESSION_ID_KEY, session_id).show();
        if let Err(e) = result {
            eprintln!("[cue] 無法送出通知：{e}");
        }
    }
}

/// 依目前 `Waiting` 的工作階段數更新 Dock 徽章，0 時移除。狀態或節點有任何變動後呼叫。
pub fn update_dock_badge(app: &AppHandle) {
    let state = app.state::<AppState>();
    // 計數到設定徽章都持有登錄鎖：Hook 與探索同時呼叫時，後設定的一定是較新的數字。
    let registry = lock(&state.registry);
    let count = registry.waiting_count();
    if BADGE_COUNT.load(Ordering::SeqCst) == count {
        return;
    }
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    let badge = i64::try_from(count).ok().filter(|&n| n > 0);
    match window.set_badge_count(badge) {
        Ok(()) => BADGE_COUNT.store(count, Ordering::SeqCst),
        Err(e) => eprintln!("[cue] 無法更新 Dock 徽章：{e}"),
    }
}

/// 通知的標題與內容：標題為工作區名稱（未歸類時為「未歸類」），內容為「<標籤或名稱>：大功告成」。
fn notice_text(workspace_name: Option<&str>, session_name: &str) -> (String, String) {
    let title = workspace_name.filter(|n| !n.trim().is_empty()).unwrap_or(UNCLASSIFIED_TITLE);
    (title.to_owned(), format!("{session_name}：大功告成"))
}

/// Cue 的任何一個視窗有焦點時，使用者已在看 Cue，不必再發通知。
fn app_is_frontmost(app: &AppHandle) -> bool {
    app.webview_windows().values().any(|w| w.is_focused().unwrap_or(false))
}

/// 是否可以發送通知。尚未決定時只請求一次授權，被拒後不再詢問。
fn permitted(app: &AppHandle) -> bool {
    let notification = app.notification();
    match notification.permission_state() {
        Ok(PermissionState::Granted) => true,
        Ok(PermissionState::Denied) | Err(_) => false,
        Ok(_) => {
            if PERMISSION_REQUESTED.swap(true, Ordering::SeqCst) {
                return false;
            }
            matches!(notification.request_permission(), Ok(PermissionState::Granted))
        }
    }
}

/// 點擊通知時走與側邊欄點擊相同的聚焦流程（含 `Done` 回到 `Idle`）。回呼在外掛的背景執行緒上，聚焦另起工作。
fn handle_action(app: &AppHandle, performed: &ActionPerformed) {
    if performed.action_id() != TAP_ACTION {
        return;
    }
    let Some(session_id) = performed
        .notification()
        .and_then(|n| n.extra().get(SESSION_ID_KEY))
        .and_then(Value::as_str)
        .map(str::to_owned)
    else {
        return;
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = commands::focus_session(app, session_id).await {
            eprintln!("[cue] 無法從通知聚焦工作階段：{e}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notice_uses_workspace_name_and_session_name() {
        assert_eq!(notice_text(Some("cue"), "後端"), ("cue".to_owned(), "後端：大功告成".to_owned()));
    }

    #[test]
    fn notice_without_workspace_is_unclassified() {
        assert_eq!(notice_text(None, "claude"), ("未歸類".to_owned(), "claude：大功告成".to_owned()));
        assert_eq!(notice_text(Some("  "), "claude").0, "未歸類");
    }
}
