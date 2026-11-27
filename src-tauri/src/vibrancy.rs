//! 主視窗的毛玻璃效果。效果視圖鋪在網頁底下，背景要半透明才看得到，不透明度由前端的背景變數決定。

use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use tauri::WebviewWindow;
use window_vibrancy::{apply_vibrancy, clear_vibrancy, NSVisualEffectMaterial};

/// 毛玻璃沒有生效的原因，給前端顯示說明用。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum VibrancyOffReason {
    /// 目前的主題是實色風格，不使用毛玻璃。
    SolidTheme,
    /// 系統無法套用效果。
    Unavailable,
}

/// 毛玻璃目前是否生效；沒有生效時附上原因。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct VibrancyStatus {
    pub active: bool,
    pub reason: Option<VibrancyOffReason>,
}

impl VibrancyStatus {
    const ACTIVE: Self = Self { active: true, reason: None };

    fn off(reason: VibrancyOffReason) -> Self {
        Self { active: false, reason: Some(reason) }
    }
}

/// 記錄主視窗是否已套用毛玻璃：每次套用都會再插入一層效果視圖，重複套用會一層層疊上去。
#[derive(Default)]
pub struct Vibrancy {
    applied: AtomicBool,
}

impl Vibrancy {
    /// 開啟或清除毛玻璃，已是目標狀態時不動視窗。AppKit 只允許在主執行緒操作視圖。
    pub fn set(&self, window: &WebviewWindow, enabled: bool) -> VibrancyStatus {
        if !enabled {
            if self.applied.swap(false, Ordering::SeqCst) {
                if let Err(e) = clear_vibrancy(window) {
                    eprintln!("[cue] 無法清除毛玻璃：{e}");
                }
            }
            return VibrancyStatus::off(VibrancyOffReason::SolidTheme);
        }
        if self.applied.load(Ordering::SeqCst) {
            return VibrancyStatus::ACTIVE;
        }
        match apply_vibrancy(window, NSVisualEffectMaterial::Sidebar, None, None) {
            Ok(()) => {
                self.applied.store(true, Ordering::SeqCst);
                VibrancyStatus::ACTIVE
            }
            Err(e) => {
                eprintln!("[cue] 無法套用毛玻璃：{e}");
                VibrancyStatus::off(VibrancyOffReason::Unavailable)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn status_serializes_reason_code() {
        let off = serde_json::to_value(VibrancyStatus::off(VibrancyOffReason::SolidTheme)).unwrap();
        assert_eq!(off, json!({ "active": false, "reason": "solid_theme" }));
        let on = serde_json::to_value(VibrancyStatus::ACTIVE).unwrap();
        assert_eq!(on, json!({ "active": true, "reason": null }));
    }
}
