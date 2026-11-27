//! 系統的深淺色外觀。
//!
//! 主題會以 `window.setTheme()` 強制視窗明暗，WebView 的 `prefers-color-scheme` 與視窗的主題事件
//! 因此跟著視窗、不跟著系統變化，所以改從系統的使用者預設值讀取，並監聽系統切換外觀時發出的通知。

use std::ptr::NonNull;

use block2::RcBlock;
use objc2_foundation::{ns_string, NSDistributedNotificationCenter, NSNotification, NSUserDefaults};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

/// 系統外觀改變時送出的事件，內容為 [`SystemAppearance`]。
pub const SYSTEM_APPEARANCE_CHANGED: &str = "system-appearance-changed";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SystemAppearance {
    Light,
    Dark,
}

impl SystemAppearance {
    /// `AppleInterfaceStyle` 只在深色時存在且為 `Dark`；淺色時沒有這個值。
    fn from_interface_style(style: Option<&str>) -> Self {
        match style {
            Some(style) if style.eq_ignore_ascii_case("dark") => Self::Dark,
            _ => Self::Light,
        }
    }
}

/// 目前的系統外觀。
pub fn current() -> SystemAppearance {
    let style = NSUserDefaults::standardUserDefaults().stringForKey(ns_string!("AppleInterfaceStyle"));
    SystemAppearance::from_interface_style(style.map(|s| s.to_string()).as_deref())
}

/// 目前的系統外觀；前端開啟「跟隨系統深淺色」時用來決定要套用哪一套主題。
#[tauri::command]
pub fn get_system_appearance() -> SystemAppearance {
    current()
}

/// 監聽系統切換深淺色（含依時間自動切換），每次切換送出 [`SYSTEM_APPEARANCE_CHANGED`]。
/// 必須在主執行緒呼叫：通知經由註冊執行緒的 run loop 送達。
pub fn watch(app: AppHandle) {
    let block = RcBlock::new(move |_: NonNull<NSNotification>| {
        if let Err(e) = app.emit(SYSTEM_APPEARANCE_CHANGED, current()) {
            eprintln!("[cue] 無法送出 {SYSTEM_APPEARANCE_CHANGED}：{e}");
        }
    });
    let center = NSDistributedNotificationCenter::defaultCenter();
    // SAFETY: 不限定發送物件與佇列；區塊只擷取可跨執行緒使用的 AppHandle。
    let observer = unsafe {
        center.addObserverForName_object_queue_usingBlock(
            Some(ns_string!("AppleInterfaceThemeChangedNotification")),
            None,
            None,
            &block,
        )
    };
    // 整個 App 期間都要收到通知，不會取消註冊，所以不保留觀察者。
    std::mem::forget(observer);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interface_style_maps_to_appearance() {
        assert_eq!(SystemAppearance::from_interface_style(Some("Dark")), SystemAppearance::Dark);
        assert_eq!(SystemAppearance::from_interface_style(Some("dark")), SystemAppearance::Dark);
        assert_eq!(SystemAppearance::from_interface_style(None), SystemAppearance::Light);
        assert_eq!(SystemAppearance::from_interface_style(Some("Light")), SystemAppearance::Light);
    }

    #[test]
    fn serializes_as_lowercase() {
        assert_eq!(serde_json::to_string(&SystemAppearance::Light).unwrap(), r#""light""#);
        assert_eq!(serde_json::to_string(&SystemAppearance::Dark).unwrap(), r#""dark""#);
    }
}
