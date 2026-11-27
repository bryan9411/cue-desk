//! 偏好設定視窗：同時只有一個，已開啟時聚焦並切到指定分頁。
//!
//! 位置大小以邏輯座標保存在 `config.window.prefs`，移動或縮放停止後、關閉前與 App 結束前各存一次。

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent};

use crate::error::CueError;
use crate::state::{lock, AppState};
use crate::window_state::{self, SaveDebounce, MAIN_WINDOW};

/// 偏好設定視窗的 label；capability 依這個名稱授權。
pub const PREFS_WINDOW: &str = "prefs";

/// 偏好設定視窗已開啟時送給它的事件名稱，內容為要切換到的 [`PrefsTab`]。
pub const PREFS_TAB: &str = "prefs-tab";

/// 主題預覽在視窗間同步的事件名稱，內容為 `{ id, source }`；`id` 為 `null` 表示結束預覽。
const THEME_PREVIEW: &str = "theme-preview";

/// `config.window` 中保存偏好設定視窗位置大小的鍵。
const KEY_PREFS: &str = "prefs";

const TITLE: &str = "偏好設定";
const DEFAULT_SIZE: (f64, f64) = (760.0, 640.0);
/// 左側分頁加上右側內容最少需要的空間，再小內容就會被擠壓換行。
const MIN_SIZE: (f64, f64) = (600.0, 440.0);

/// 偏好設定的分頁。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PrefsTab {
    #[default]
    General,
    Terminal,
    Appearance,
    Notifications,
    Advanced,
}

impl PrefsTab {
    fn as_str(self) -> &'static str {
        match self {
            PrefsTab::General => "general",
            PrefsTab::Terminal => "terminal",
            PrefsTab::Appearance => "appearance",
            PrefsTab::Notifications => "notifications",
            PrefsTab::Advanced => "advanced",
        }
    }
}

/// 頁面網址；第一次開啟時以網址參數帶入初始分頁，頁面不必等事件就能畫出正確的分頁。
fn page_path(tab: PrefsTab) -> String {
    format!("prefs.html?tab={}", tab.as_str())
}

/// 開啟偏好設定視窗。已開啟時聚焦，有指定分頁才切換；沒指定時維持使用者原本看的分頁。
pub fn open_prefs<R: Runtime>(app: &AppHandle<R>, tab: Option<PrefsTab>) -> Result<(), CueError> {
    match app.get_webview_window(PREFS_WINDOW) {
        Some(window) => focus_existing(&window, tab),
        None => create(app, tab.unwrap_or_default()),
    }
}

fn focus_existing<R: Runtime>(window: &WebviewWindow<R>, tab: Option<PrefsTab>) -> Result<(), CueError> {
    window.unminimize().map_err(window_error)?;
    window.show().map_err(window_error)?;
    window.set_focus().map_err(window_error)?;
    if let Some(tab) = tab {
        window.emit_to(PREFS_WINDOW, PREFS_TAB, tab).map_err(window_error)?;
    }
    Ok(())
}

/// 先以隱藏狀態建立，套用保存的位置大小後才顯示，避免視窗先出現在預設位置再跳開。
fn create<R: Runtime>(app: &AppHandle<R>, tab: PrefsTab) -> Result<(), CueError> {
    let saved = lock(&app.state::<AppState>().config).window.get(KEY_PREFS).and_then(window_state::parse_rect);
    let window = WebviewWindowBuilder::new(app, PREFS_WINDOW, WebviewUrl::App(page_path(tab).into()))
        .title(TITLE)
        .inner_size(DEFAULT_SIZE.0, DEFAULT_SIZE.1)
        .min_inner_size(MIN_SIZE.0, MIN_SIZE.1)
        .resizable(true)
        .center()
        .visible(false)
        .build()
        .map_err(window_error)?;
    if let Some(rect) = saved {
        if let Err(e) = window_state::apply_saved(&window, rect) {
            eprintln!("[cue] 無法還原偏好設定視窗位置：{e}");
        }
    }
    window.show().map_err(window_error)?;
    window.set_focus().map_err(window_error)
}

/// 立即保存偏好設定視窗目前的位置大小。視窗沒開時不做任何事。
pub fn save_now<R: Runtime>(app: &AppHandle<R>) {
    let Some(rect) = app.get_webview_window(PREFS_WINDOW).as_ref().and_then(window_state::frame) else {
        return;
    };
    let state = app.state::<AppState>();
    let mut config = lock(&state.config);
    if window_state::record_rect(&mut config.window, KEY_PREFS, rect) {
        state.save_config(&config);
    }
}

fn window_error(e: tauri::Error) -> CueError {
    CueError::Io(format!("無法開啟偏好設定視窗：{e}"))
}

/// 偏好設定視窗位置大小的保存排程。
#[derive(Default)]
pub struct PrefsTracker {
    debounce: SaveDebounce,
}

impl PrefsTracker {
    /// 掛在 `Builder::on_window_event` 上。關閉後就取不到視窗，所以關閉前要先存，不能等 debounce。
    pub fn handle_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
        if window.label() != PREFS_WINDOW {
            return;
        }
        let app = window.app_handle();
        match event {
            WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                app.state::<PrefsTracker>().debounce.schedule(app, save_now);
            }
            WindowEvent::CloseRequested { .. } => save_now(app),
            WindowEvent::Destroyed => end_preview(app),
            _ => {}
        }
    }
}

/// 偏好設定視窗關閉時若還在預覽主題，主視窗會停在預覽的主題上；頁面自己來不及送出結束預覽，改由這裡代送。
fn end_preview<R: Runtime>(app: &AppHandle<R>) {
    let payload = serde_json::json!({ "id": null, "source": PREFS_WINDOW });
    if let Err(e) = app.emit_to(MAIN_WINDOW, THEME_PREVIEW, payload) {
        eprintln!("[cue] 無法送出 {THEME_PREVIEW}：{e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tabs_use_lowercase_names_on_both_sides() {
        let all = [PrefsTab::General, PrefsTab::Terminal, PrefsTab::Appearance, PrefsTab::Notifications, PrefsTab::Advanced];
        for tab in all {
            assert_eq!(serde_json::to_value(tab).unwrap(), serde_json::json!(tab.as_str()));
            assert_eq!(serde_json::from_value::<PrefsTab>(serde_json::json!(tab.as_str())).unwrap(), tab);
        }
    }

    #[test]
    fn unknown_tab_is_rejected() {
        assert!(serde_json::from_value::<PrefsTab>(serde_json::json!("themes")).is_err());
    }

    #[test]
    fn page_path_carries_initial_tab() {
        assert_eq!(page_path(PrefsTab::Appearance), "prefs.html?tab=appearance");
        assert_eq!(page_path(PrefsTab::default()), "prefs.html?tab=general");
    }
}
