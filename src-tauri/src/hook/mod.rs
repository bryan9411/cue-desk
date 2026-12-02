//! Hook 通道：AI CLI 的 Hook 經 `~/.cue/run/cue.sock` 回報狀態，Cue 以 tty 對應工作階段並更新燈號。
//!
//! `Running`／`Waiting`／`Done` 只從這裡進來；Cue 不解析終端機輸出，也不以閒置時間推測狀態。

pub mod install_script;
pub mod protocol;
pub mod server;

use std::path::PathBuf;
use std::sync::OnceLock;

use tauri::{AppHandle, Emitter, Manager};

use crate::config::cue_dir;
use crate::notify;
use crate::registry::StatusUpdate;
use crate::state::{lock, AppState};

use protocol::HookUpdate;

/// 單一工作階段狀態變動時送給前端的事件，內容為 [`StatusUpdate`]。
pub const SESSION_STATUS_UPDATE: &str = "session-status-update";

/// 本次啟動實際建立的 socket；結束時只刪除自己建立的。
static BOUND_SOCKET: OnceLock<PathBuf> = OnceLock::new();

/// `~/.cue/run/cue.sock`；取不到 `HOME` 時回傳 `None`。
pub fn socket_path() -> Option<PathBuf> {
    Some(cue_dir()?.join("run").join("cue.sock"))
}

/// 在背景啟動 Hook 伺服器。需在 `AppState` 註冊之後呼叫；失敗只記錄錯誤，其餘功能照常。
pub fn start(app: AppHandle) {
    let Some(path) = socket_path() else {
        eprintln!("[cue] 取不到 HOME，不啟動 Hook 伺服器");
        return;
    };
    tauri::async_runtime::spawn(async move {
        let listener = match server::bind(&path) {
            Ok(listener) => listener,
            Err(e) => {
                eprintln!("[cue] 無法建立 Hook socket {}：{e}", path.display());
                return;
            }
        };
        let _ = BOUND_SOCKET.set(path);
        server::serve(listener, move |update| apply(&app, update)).await;
    });
}

/// App 結束時刪除 socket，讓 `cue-notify` 看到 socket 不存在就直接結束。
pub fn remove_socket() {
    if let Some(path) = BOUND_SOCKET.get() {
        if let Err(e) = server::remove_socket_file(path) {
            eprintln!("[cue] 無法刪除 Hook socket {}：{e}", path.display());
        }
    }
}

/// 送出單一工作階段的狀態變動。
pub fn emit_status(app: &AppHandle, update: &StatusUpdate) {
    if let Err(e) = app.emit(SESSION_STATUS_UPDATE, update) {
        eprintln!("[cue] 無法送出 {SESSION_STATUS_UPDATE}：{e}");
    }
}

fn apply(app: &AppHandle, update: HookUpdate) {
    let state = app.state::<AppState>();
    let updates = lock(&state.registry).set_status_by_tty(&update.tty, update.status, update.extra);
    for u in &updates {
        emit_status(app, u);
    }
    notify::update_dock_badge(app);
    notify::notify_done(app, &updates);
}
