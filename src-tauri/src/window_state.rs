//! 主視窗的窄版／寬版型態與各自的位置大小。
//!
//! 型態只由內容寬度決定（≥ [`WIDE_MIN_WIDTH`] 邏輯 px 為寬版），所以使用者拖拉寬度就會自然切換，
//! 前端也能用同一個斷點以 media query 判斷，兩邊不必互相通知。
//! 位置與大小一律以邏輯座標（point）保存：多螢幕的縮放倍率不同時，實體像素無法互相比較。

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Runtime, WebviewWindow, Window, WindowEvent};

use crate::error::CueError;
use crate::state::{lock, AppState};

/// 追蹤位置大小的視窗。偏好設定等其他視窗不保存型態。
pub const MAIN_WINDOW: &str = "main";

/// 寬版的最小內容寬度（邏輯 px，等於前端的 CSS px）。
pub const WIDE_MIN_WIDTH: f64 = 640.0;

/// 拖曳或縮放停止這麼久之後才保存，避免拖曳過程中每一格都寫設定。
const SAVE_DEBOUNCE: Duration = Duration::from_millis(500);

/// 標題列高度；保存位置至少要讓這一條露在螢幕內，使用者才拖得回來。
const TITLE_BAR_HEIGHT: f64 = 28.0;
/// 標題列至少要有這麼寬、這麼高落在同一個螢幕內才算拿得到。
const MIN_VISIBLE_WIDTH: f64 = 80.0;
const MIN_VISIBLE_HEIGHT: f64 = 20.0;

/// 手動編輯設定檔時可能寫出的離譜尺寸，超出範圍就當作沒有保存。
const MIN_SAVED_SIZE: f64 = 100.0;
const MAX_SAVED_SIZE: f64 = 20_000.0;

/// `config.window` 中的鍵。
const KEY_LAYOUT: &str = "layout";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Layout {
    Narrow,
    Wide,
}

impl Layout {
    /// 在 `config.window` 中保存這個型態位置大小的鍵。
    fn key(self) -> &'static str {
        match self {
            Layout::Narrow => "narrow",
            Layout::Wide => "wide",
        }
    }

    fn other(self) -> Self {
        match self {
            Layout::Narrow => Layout::Wide,
            Layout::Wide => Layout::Narrow,
        }
    }

    /// 沒有保存值時的內容尺寸（寬、高）。
    fn default_size(self) -> (f64, f64) {
        match self {
            Layout::Narrow => (320.0, 850.0),
            Layout::Wide => (860.0, 620.0),
        }
    }
}

/// 邏輯座標的矩形。視窗用它表示外框左上角與內容區大小；螢幕用它表示整個螢幕範圍。
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// 依內容寬度判斷型態。
pub fn layout_for_width(width: f64) -> Layout {
    if width >= WIDE_MIN_WIDTH {
        Layout::Wide
    } else {
        Layout::Narrow
    }
}

/// 最後使用的型態；沒有或不認得時為窄版。
pub fn saved_layout(window: &Map<String, Value>) -> Layout {
    window
        .get(KEY_LAYOUT)
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or(Layout::Narrow)
}

/// 某個型態保存的位置大小。數值不合理，或寬度其實屬於另一個型態時視為沒有保存，
/// 否則套用後會切到錯的型態。
pub fn saved_rect(window: &Map<String, Value>, layout: Layout) -> Option<Rect> {
    parse_rect(window.get(layout.key())?).filter(|rect| layout_for_width(rect.width) == layout)
}

/// 讀回保存的位置大小；手動編輯成型別不符、非有限值或離譜尺寸時視為沒有保存。
pub fn parse_rect(value: &Value) -> Option<Rect> {
    let rect: Rect = serde_json::from_value(value.clone()).ok()?;
    let finite = [rect.x, rect.y, rect.width, rect.height].iter().all(|v| v.is_finite());
    let sane_size = |v: f64| (MIN_SAVED_SIZE..=MAX_SAVED_SIZE).contains(&v);
    (finite && sane_size(rect.width) && sane_size(rect.height)).then_some(rect)
}

/// 把位置大小記在 `key` 下。回傳是否有變動（沒變動就不必寫檔）。
pub fn record_rect(window: &mut Map<String, Value>, key: &str, rect: Rect) -> bool {
    let value = serde_json::to_value(rect).unwrap_or(Value::Null);
    if window.get(key) == Some(&value) {
        return false;
    }
    window.insert(key.into(), value);
    true
}

/// 記錄目前型態與它的位置大小。回傳是否有變動（沒變動就不必寫檔）。
pub fn record(window: &mut Map<String, Value>, layout: Layout, rect: Rect) -> bool {
    let layout_value = serde_json::to_value(layout).unwrap_or(Value::Null);
    let layout_changed = window.get(KEY_LAYOUT) != Some(&layout_value);
    if layout_changed {
        window.insert(KEY_LAYOUT.into(), layout_value);
    }
    let rect_changed = record_rect(window, layout.key(), rect);
    layout_changed || rect_changed
}

/// 視窗的標題列是否有足夠的部分落在某個螢幕內。
pub fn is_reachable(rect: Rect, monitors: &[Rect]) -> bool {
    monitors.iter().any(|m| {
        let visible_width = (rect.x + rect.width).min(m.x + m.width) - rect.x.max(m.x);
        let visible_height = (rect.y + TITLE_BAR_HEIGHT).min(m.y + m.height) - rect.y.max(m.y);
        visible_width >= MIN_VISIBLE_WIDTH && visible_height >= MIN_VISIBLE_HEIGHT
    })
}

/// 依保存的位置大小還原主視窗；沒有保存值時沿用視窗設定的窄版預設。
pub fn restore<R: Runtime>(window: &WebviewWindow<R>, config: &Map<String, Value>) {
    let layout = saved_layout(config);
    let result = match saved_rect(config, layout) {
        Some(rect) => apply_saved(window, rect),
        None if layout == Layout::Wide => apply_default(window, layout).and_then(|_| window.center()),
        None => Ok(()),
    };
    if let Err(e) = result {
        eprintln!("[cue] 無法還原視窗位置：{e}");
    }
}

/// 切換到另一個型態並回傳它。先立即保存目前型態，不等 debounce，否則剛移動過的位置會遺失。
pub fn toggle<R: Runtime>(window: &WebviewWindow<R>) -> Result<Layout, CueError> {
    let state = window.state::<AppState>();
    let current = match capture(window) {
        Some((layout, rect)) => {
            persist(&state, layout, rect);
            layout
        }
        None => layout_for_width(logical_inner_size(window).map_err(io_error)?.0),
    };
    let target = current.other();
    let saved = saved_rect(&lock(&state.config).window, target);
    let result = match saved {
        Some(rect) => apply_saved(window, rect),
        None => apply_default(window, target),
    };
    result.map_err(io_error)?;
    Ok(target)
}

/// 套用保存值；保存位置已不在任何螢幕內（例如外接螢幕拔掉了）時置中。
pub fn apply_saved<R: Runtime>(window: &WebviewWindow<R>, rect: Rect) -> tauri::Result<()> {
    window.set_size(LogicalSize::new(rect.width, rect.height))?;
    if is_reachable(rect, &logical_monitors(window)?) {
        window.set_position(LogicalPosition::new(rect.x, rect.y))
    } else {
        window.center()
    }
}

/// 套用預設尺寸並保留目前位置。
fn apply_default<R: Runtime>(window: &WebviewWindow<R>, layout: Layout) -> tauri::Result<()> {
    let (width, height) = layout.default_size();
    window.set_size(LogicalSize::new(width, height))
}

/// 以邏輯座標取得目前型態與位置大小。
fn capture<R: Runtime>(window: &WebviewWindow<R>) -> Option<(Layout, Rect)> {
    frame(window).map(|rect| (layout_for_width(rect.width), rect))
}

/// 以邏輯座標取得外框左上角與內容區大小。最小化或全螢幕時回傳 `None`，那不是使用者想保存的尺寸。
pub fn frame<R: Runtime>(window: &WebviewWindow<R>) -> Option<Rect> {
    if window.is_minimized().unwrap_or(true) || window.is_fullscreen().unwrap_or(true) {
        return None;
    }
    let scale = window.scale_factor().ok()?;
    let position = window.outer_position().ok()?.to_logical::<f64>(scale);
    let (width, height) = logical_inner_size(window).ok()?;
    Some(Rect { x: position.x, y: position.y, width, height })
}

fn logical_inner_size<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<(f64, f64)> {
    let size = window.inner_size()?.to_logical::<f64>(window.scale_factor()?);
    Ok((size.width, size.height))
}

/// 各螢幕的範圍。每個螢幕以自己的縮放倍率換算，才能和視窗的邏輯座標比較。
fn logical_monitors<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<Vec<Rect>> {
    Ok(window
        .available_monitors()?
        .iter()
        .map(|m| {
            let scale = m.scale_factor();
            let position = m.position().to_logical::<f64>(scale);
            let size = m.size().to_logical::<f64>(scale);
            Rect { x: position.x, y: position.y, width: size.width, height: size.height }
        })
        .collect())
}

fn persist(state: &AppState, layout: Layout, rect: Rect) {
    let mut config = lock(&state.config);
    if record(&mut config.window, layout, rect) {
        state.save_config(&config);
    }
}

/// 立即保存主視窗目前的位置大小（App 結束前）。視窗已關閉時不做任何事。
pub fn save_now<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else { return };
    if let Some((layout, rect)) = capture(&window) {
        persist(&app.state::<AppState>(), layout, rect);
    }
}

fn io_error(e: tauri::Error) -> CueError {
    CueError::Io(format!("無法調整視窗：{e}"))
}

/// 移動與縮放事件的 debounce：每次排程遞增世代，等待結束時世代沒變才保存。
#[derive(Default)]
pub struct SaveDebounce {
    generation: Arc<AtomicU64>,
}

impl SaveDebounce {
    /// 最後一次排程後 [`SAVE_DEBOUNCE`] 內沒有新的排程，才執行 `save`。
    pub fn schedule<R: Runtime>(&self, app: &AppHandle<R>, save: fn(&AppHandle<R>)) {
        let generation = Arc::clone(&self.generation);
        let scheduled = generation.fetch_add(1, Ordering::SeqCst) + 1;
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(SAVE_DEBOUNCE).await;
            if generation.load(Ordering::SeqCst) == scheduled {
                save(&app);
            }
        });
    }
}

/// 主視窗位置大小的保存排程。
#[derive(Default)]
pub struct WindowTracker {
    debounce: SaveDebounce,
}

impl WindowTracker {
    /// 掛在 `Builder::on_window_event` 上。
    pub fn handle_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
        if window.label() != MAIN_WINDOW || !matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
            return;
        }
        let app = window.app_handle();
        app.state::<WindowTracker>().debounce.schedule(app, save_now);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect { x, y, width, height }
    }

    fn window_map(value: Value) -> Map<String, Value> {
        value.as_object().cloned().unwrap()
    }

    #[test]
    fn width_decides_layout() {
        assert_eq!(layout_for_width(320.0), Layout::Narrow);
        assert_eq!(layout_for_width(639.5), Layout::Narrow);
        assert_eq!(layout_for_width(640.0), Layout::Wide);
        assert_eq!(layout_for_width(860.0), Layout::Wide);
    }

    #[test]
    fn defaults_belong_to_their_own_layout() {
        for layout in [Layout::Narrow, Layout::Wide] {
            assert_eq!(layout_for_width(layout.default_size().0), layout);
        }
    }

    #[test]
    fn missing_or_unknown_layout_is_narrow() {
        assert_eq!(saved_layout(&Map::new()), Layout::Narrow);
        assert_eq!(saved_layout(&window_map(json!({ "layout": "huge" }))), Layout::Narrow);
        assert_eq!(saved_layout(&window_map(json!({ "layout": "wide" }))), Layout::Wide);
    }

    #[test]
    fn record_then_read_back_each_layout_separately() {
        let mut window = Map::new();
        let narrow = rect(0.0, 25.0, 320.0, 850.0);
        let wide = rect(200.0, 100.0, 900.0, 640.0);
        assert!(record(&mut window, Layout::Narrow, narrow));
        assert!(record(&mut window, Layout::Wide, wide));
        assert_eq!(saved_layout(&window), Layout::Wide);
        assert_eq!(saved_rect(&window, Layout::Narrow), Some(narrow));
        assert_eq!(saved_rect(&window, Layout::Wide), Some(wide));
    }

    #[test]
    fn recording_the_same_values_reports_no_change() {
        let mut window = Map::new();
        let narrow = rect(0.0, 25.0, 320.0, 850.0);
        assert!(record(&mut window, Layout::Narrow, narrow));
        assert!(!record(&mut window, Layout::Narrow, narrow));
        assert!(record(&mut window, Layout::Narrow, rect(10.0, 25.0, 320.0, 850.0)));
    }

    #[test]
    fn record_keeps_unrelated_keys() {
        let mut window = window_map(json!({ "future": 1 }));
        record(&mut window, Layout::Narrow, rect(0.0, 0.0, 320.0, 850.0));
        assert_eq!(window.get("future"), Some(&json!(1)));
    }

    #[test]
    fn rejects_rects_that_do_not_fit_their_layout() {
        let window = window_map(json!({
            "narrow": { "x": 0, "y": 0, "width": 900, "height": 600 },
            "wide": { "x": 0, "y": 0, "width": 1e9, "height": 600 },
        }));
        assert_eq!(saved_rect(&window, Layout::Narrow), None);
        assert_eq!(saved_rect(&window, Layout::Wide), None);
    }

    #[test]
    fn rejects_malformed_rects() {
        let window = window_map(json!({
            "narrow": { "x": 0, "y": 0, "width": "320", "height": 850 },
            "wide": { "x": 0, "y": 0, "width": 860, "height": 10 },
        }));
        assert_eq!(saved_rect(&window, Layout::Narrow), None);
        assert_eq!(saved_rect(&window, Layout::Wide), None);
    }

    #[test]
    fn record_rect_reports_changes_and_reads_back() {
        let mut window = Map::new();
        let prefs = rect(300.0, 200.0, 760.0, 640.0);
        assert!(record_rect(&mut window, "prefs", prefs));
        assert!(!record_rect(&mut window, "prefs", prefs));
        assert_eq!(window.get("prefs").and_then(parse_rect), Some(prefs));
        assert_eq!(saved_layout(&window), Layout::Narrow, "不影響主視窗的型態");
    }

    #[test]
    fn parse_rect_rejects_malformed_values() {
        assert_eq!(parse_rect(&json!({ "x": 0, "y": 0, "width": 760 })), None);
        assert_eq!(parse_rect(&json!({ "x": 0, "y": 0, "width": 760, "height": 50 })), None);
        assert_eq!(parse_rect(&json!("760x640")), None);
    }

    #[test]
    fn reachable_when_title_bar_is_on_some_monitor() {
        let monitors = [rect(0.0, 0.0, 1440.0, 900.0), rect(1440.0, -200.0, 1920.0, 1080.0)];
        assert!(is_reachable(rect(100.0, 100.0, 320.0, 850.0), &monitors));
        assert!(is_reachable(rect(2000.0, -150.0, 860.0, 620.0), &monitors));
        // 大半在螢幕外，但標題列仍露出足夠寬度。
        assert!(is_reachable(rect(-200.0, 600.0, 320.0, 850.0), &monitors));
    }

    #[test]
    fn unreachable_when_monitor_is_gone_or_title_bar_hidden() {
        let monitors = [rect(0.0, 0.0, 1440.0, 900.0)];
        // 原本在已拔掉的外接螢幕上。
        assert!(!is_reachable(rect(2000.0, 100.0, 860.0, 620.0), &monitors));
        // 只露出不到可拖曳寬度。
        assert!(!is_reachable(rect(-270.0, 100.0, 320.0, 850.0), &monitors));
        // 標題列在螢幕底部之下。
        assert!(!is_reachable(rect(100.0, 890.0, 320.0, 850.0), &monitors));
        assert!(!is_reachable(rect(100.0, 100.0, 320.0, 850.0), &[]));
    }
}
