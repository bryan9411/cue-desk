//! 螢幕資訊與座標換算。
//!
//! 搬動終端機視窗用的 AppleScript `bounds` 以點（points）為單位，原點在主螢幕左上角、y 向下。
//! Cocoa 的原點在主螢幕左下角、y 向上；Tauri 回報的則是實體像素。這裡把兩者都換成 AppleScript 座標。

use std::ptr::NonNull;
use std::sync::mpsc;

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSApplicationDidChangeScreenParametersNotification, NSScreen};
use objc2_foundation::{NSNotification, NSNotificationCenter, NSRect};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize};

use crate::error::CueError;
use crate::model::{Bounds, ScreenIndex};
use crate::window_state::MAIN_WINDOW;

/// 螢幕接上、拔除或排列改變時送出的事件，內容為螢幕數量。
pub const SCREENS_CHANGED: &str = "screens-changed";

/// 一個螢幕的範圍，皆為 AppleScript 座標。
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenInfo {
    pub index: ScreenIndex,
    pub is_primary: bool,
    /// 整個螢幕。
    pub frame_as: Bounds,
    /// 扣掉選單列與 Dock 後可放視窗的範圍。
    pub visible_as: Bounds,
    /// 每個點對應的實體像素數（Retina 為 2）。
    pub scale: f64,
}

/// `NSScreen` 回報的原始值（Cocoa 座標）。
struct CocoaScreen {
    frame: NSRect,
    visible: NSRect,
    scale: f64,
}

/// 目前所有螢幕：主螢幕在最前（「螢幕 1」），其他由左到右排列。
///
/// 可在任何執行緒呼叫；不在主執行緒時會等主執行緒查完，所以呼叫時不可持有主執行緒會用到的鎖。
pub fn screens(app: &AppHandle) -> Result<Vec<ScreenInfo>, CueError> {
    let (sender, receiver) = mpsc::channel();
    app.run_on_main_thread(move || {
        if let Some(mtm) = MainThreadMarker::new() {
            let _ = sender.send(query_screens(mtm));
        }
    })
    .map_err(screen_error)?;
    receiver.recv().map_err(screen_error)
}

/// Cue 主視窗的外框（AppleScript 座標）。
pub fn cue_window_rect_as(app: &AppHandle) -> Result<Bounds, CueError> {
    let window = app.get_webview_window(MAIN_WINDOW).ok_or(CueError::ObjectNotFound)?;
    let position = window.outer_position().map_err(screen_error)?;
    let size = window.outer_size().map_err(screen_error)?;
    let scale = window.scale_factor().map_err(screen_error)?;
    Ok(tauri_physical_to_points(position, size, scale))
}

/// 視窗所在的螢幕；跨螢幕時取重疊面積最大的。視窗完全在螢幕外時為 `None`。
pub fn screen_containing(window: Bounds, screens: &[ScreenInfo]) -> Option<&ScreenInfo> {
    screens
        .iter()
        .map(|screen| (overlap_area(window, screen.frame_as), screen))
        .filter(|(area, _)| *area > 0)
        .max_by_key(|(area, _)| *area)
        .map(|(_, screen)| screen)
}

/// 監聽螢幕設定變化，每次變化送出 [`SCREENS_CHANGED`]。
pub fn watch(app: AppHandle) {
    let block = RcBlock::new(move |_: NonNull<NSNotification>| {
        // AppKit 在主執行緒送出這個通知。
        let Some(mtm) = MainThreadMarker::new() else { return };
        if let Err(e) = app.emit(SCREENS_CHANGED, NSScreen::screens(mtm).len()) {
            eprintln!("[cue] 無法送出 {SCREENS_CHANGED}：{e}");
        }
    });
    let center = NSNotificationCenter::defaultCenter();
    // SAFETY: 不限定發送物件與佇列；區塊只擷取可跨執行緒使用的 AppHandle。
    let observer = unsafe {
        center.addObserverForName_object_queue_usingBlock(
            Some(NSApplicationDidChangeScreenParametersNotification),
            None,
            None,
            &block,
        )
    };
    // 整個 App 期間都要收到通知，不會取消註冊，所以不保留觀察者。
    std::mem::forget(observer);
}

/// Cocoa 矩形轉成 AppleScript 座標。`primary_height` 是主螢幕的高度（點），不是矩形所在螢幕的高度。
pub fn cocoa_to_applescript(rect: NSRect, primary_height: f64) -> Bounds {
    let top = primary_height - (rect.origin.y + rect.size.height);
    bounds_from_points(rect.origin.x, top, rect.size.width, rect.size.height)
}

/// Tauri 的實體像素位置與大小轉成點。`scale` 必須是該視窗或螢幕自己的縮放倍率。
pub fn tauri_physical_to_points(position: PhysicalPosition<i32>, size: PhysicalSize<u32>, scale: f64) -> Bounds {
    let position = position.to_logical::<f64>(scale);
    let size = size.to_logical::<f64>(scale);
    bounds_from_points(position.x, position.y, size.width, size.height)
}

fn bounds_from_points(left: f64, top: f64, width: f64, height: f64) -> Bounds {
    Bounds {
        left: left.round() as i32,
        top: top.round() as i32,
        right: (left + width).round() as i32,
        bottom: (top + height).round() as i32,
    }
}

fn overlap_area(a: Bounds, b: Bounds) -> i64 {
    let width = a.right.min(b.right) - a.left.max(b.left);
    let height = a.bottom.min(b.bottom) - a.top.max(b.top);
    i64::from(width.max(0)) * i64::from(height.max(0))
}

fn query_screens(mtm: MainThreadMarker) -> Vec<ScreenInfo> {
    let cocoa = NSScreen::screens(mtm)
        .iter()
        .map(|screen| CocoaScreen {
            frame: screen.frame(),
            visible: screen.visibleFrame(),
            scale: screen.backingScaleFactor(),
        })
        .collect();
    to_screen_infos(cocoa)
}

/// `NSScreen.screens` 的第一個固定是主螢幕（座標原點所在），其餘順序不固定，所以另外排序。
fn to_screen_infos(cocoa: Vec<CocoaScreen>) -> Vec<ScreenInfo> {
    let Some(primary_height) = cocoa.first().map(|primary| primary.frame.size.height) else {
        return Vec::new();
    };
    let mut screens: Vec<ScreenInfo> = cocoa
        .into_iter()
        .enumerate()
        .map(|(index, screen)| ScreenInfo {
            index,
            is_primary: index == 0,
            frame_as: cocoa_to_applescript(screen.frame, primary_height),
            visible_as: cocoa_to_applescript(screen.visible, primary_height),
            scale: screen.scale,
        })
        .collect();
    screens[1..].sort_by_key(|screen| (screen.frame_as.left, screen.frame_as.top));
    for (index, screen) in screens.iter_mut().enumerate() {
        screen.index = index;
    }
    screens
}

fn screen_error(e: impl std::fmt::Display) -> CueError {
    CueError::Io(format!("無法取得螢幕資訊：{e}"))
}

#[cfg(test)]
mod tests {
    use objc2_foundation::{NSPoint, NSSize};

    use super::*;

    const MENU_BAR: f64 = 37.0;
    const DOCK: f64 = 70.0;

    fn rect(x: f64, y: f64, width: f64, height: f64) -> NSRect {
        NSRect::new(NSPoint::new(x, y), NSSize::new(width, height))
    }

    fn bounds(left: i32, top: i32, right: i32, bottom: i32) -> Bounds {
        Bounds { left, top, right, bottom }
    }

    /// Retina 筆電主螢幕（1512×982 點），選單列在上、Dock 在下。
    fn laptop() -> CocoaScreen {
        CocoaScreen {
            frame: rect(0.0, 0.0, 1512.0, 982.0),
            visible: rect(0.0, DOCK, 1512.0, 982.0 - MENU_BAR - DOCK),
            scale: 2.0,
        }
    }

    /// 一般解析度外接螢幕（1920×1080 點），上方有 25 點的選單列；`x`、`y` 為 Cocoa 座標的左下角。
    fn external(x: f64, y: f64) -> CocoaScreen {
        CocoaScreen {
            frame: rect(x, y, 1920.0, 1080.0),
            visible: rect(x, y, 1920.0, 1055.0),
            scale: 1.0,
        }
    }

    #[test]
    fn primary_visible_frame_excludes_menu_bar_and_dock() {
        let screens = to_screen_infos(vec![laptop()]);
        assert_eq!(screens.len(), 1);
        assert!(screens[0].is_primary);
        assert_eq!(screens[0].frame_as, bounds(0, 0, 1512, 982));
        assert_eq!(screens[0].visible_as, bounds(0, 37, 1512, 912));
    }

    #[test]
    fn converts_external_screen_in_each_arrangement() {
        // （排列、外接螢幕的 Cocoa 左下角、預期的整個螢幕、預期的可用範圍）
        let cases = [
            ("右側、頂端對齊", (1512.0, -98.0), bounds(1512, 0, 3432, 1080), bounds(1512, 25, 3432, 1080)),
            ("上方、置中", (-204.0, 982.0), bounds(-204, -1080, 1716, 0), bounds(-204, -1055, 1716, 0)),
            ("左側、底端對齊", (-1920.0, 0.0), bounds(-1920, -98, 0, 982), bounds(-1920, -73, 0, 982)),
        ];
        for (name, (x, y), frame, visible) in cases {
            let screens = to_screen_infos(vec![laptop(), external(x, y)]);
            assert_eq!(screens[0].frame_as, bounds(0, 0, 1512, 982), "{name}");
            assert!(!screens[1].is_primary, "{name}");
            assert_eq!(screens[1].frame_as, frame, "{name}");
            assert_eq!(screens[1].visible_as, visible, "{name}");
            assert_eq!(screens[1].scale, 1.0, "{name}");
        }
    }

    #[test]
    fn primary_comes_first_and_others_go_left_to_right() {
        let screens = to_screen_infos(vec![laptop(), external(1512.0, 0.0), external(-1920.0, 0.0)]);
        let order: Vec<_> = screens.iter().map(|s| (s.index, s.is_primary, s.frame_as.left)).collect();
        assert_eq!(order, [(0, true, 0), (1, false, -1920), (2, false, 1512)]);
    }

    #[test]
    fn no_screens_gives_empty_list() {
        assert!(to_screen_infos(Vec::new()).is_empty());
    }

    #[test]
    fn physical_pixels_are_divided_by_own_scale() {
        // 同樣是 320×850 點的視窗：在 Retina 主螢幕是兩倍像素，在外接螢幕像素等於點。
        let retina = tauri_physical_to_points(PhysicalPosition::new(200, 100), PhysicalSize::new(640, 1700), 2.0);
        assert_eq!(retina, bounds(100, 50, 420, 900));
        let external = tauri_physical_to_points(PhysicalPosition::new(-1900, -60), PhysicalSize::new(320, 850), 1.0);
        assert_eq!(external, bounds(-1900, -60, -1580, 790));
    }

    #[test]
    fn window_belongs_to_screen_with_largest_overlap() {
        let screens = to_screen_infos(vec![laptop(), external(1512.0, -98.0)]);
        let index_of = |window| screen_containing(window, &screens).map(|s| s.index);
        assert_eq!(index_of(bounds(100, 50, 420, 900)), Some(0));
        assert_eq!(index_of(bounds(1400, 50, 1720, 900)), Some(1), "大部分在外接螢幕");
        assert_eq!(index_of(bounds(1300, 50, 1620, 900)), Some(0), "大部分在主螢幕");
        assert_eq!(index_of(bounds(5000, 50, 5320, 900)), None);
    }

    #[test]
    #[ignore = "印出本機的螢幕資訊，需要圖形工作階段"]
    fn print_local_screens() {
        // SAFETY: 測試不在主執行緒執行，但沒有其他程式碼同時使用 AppKit，這裡也只讀取數值。
        let mtm = unsafe { MainThreadMarker::new_unchecked() };
        let screens = query_screens(mtm);
        println!("{screens:#?}");
        assert!(screens.first().is_some_and(|s| s.is_primary && s.frame_as.left == 0 && s.frame_as.top == 0));
    }
}
