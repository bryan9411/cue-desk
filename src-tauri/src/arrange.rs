//! 終端機視窗的排列位置。座標一律是 AppleScript 座標（點，主螢幕左上角為原點、y 向下）。

use tauri::AppHandle;

use crate::error::CueError;
use crate::model::Bounds;
use crate::screen;

/// 終端機視窗至少保留的大小；Cue 旁邊空間不足時寧可與 Cue 重疊，也不把視窗壓到無法使用。
const MIN_WIDTH: i32 = 480;
const MIN_HEIGHT: i32 = 320;

/// Cue 目前位置旁邊的並排位置。會等主執行緒回應，呼叫時不可持有主執行緒會用到的鎖。
pub fn beside_cue(app: &AppHandle) -> Result<Bounds, CueError> {
    let cue_window = screen::cue_window_rect_as(app)?;
    let screens = screen::screens(app)?;
    let screen = screen::screen_containing(cue_window, &screens)
        .or(screens.first())
        .ok_or(CueError::ObjectNotFound)?;
    Ok(beside_rect(cue_window, screen.visible_as))
}

/// Cue 右側、與 Cue 同高，向右填滿 `visible`（Cue 所在螢幕的可用範圍），且不超出該範圍。
pub fn beside_rect(cue_window: Bounds, visible: Bounds) -> Bounds {
    let (left, right) = fit_span((cue_window.right, visible.right), (visible.left, visible.right), MIN_WIDTH);
    let (top, bottom) = fit_span((cue_window.top, cue_window.bottom), (visible.top, visible.bottom), MIN_HEIGHT);
    Bounds { left, top, right, bottom }
}

/// 把一段範圍夾限在 `limit` 內；長度不足 `min_len` 時在 `limit` 容許的範圍內補足。
fn fit_span(span: (i32, i32), limit: (i32, i32), min_len: i32) -> (i32, i32) {
    let (limit_start, limit_end) = limit;
    let min_len = min_len.min(limit_end - limit_start);
    let start = span.0.clamp(limit_start, limit_end - min_len);
    let end = span.1.clamp(start + min_len, limit_end);
    (start, end)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Retina 筆電主螢幕（1512×982 點）扣掉選單列與 Dock。
    const LAPTOP: Bounds = bounds(0, 37, 1512, 912);
    /// 主螢幕右側的一般解析度外接螢幕（1920×1080 點）扣掉選單列。
    const EXTERNAL: Bounds = bounds(1512, 25, 3432, 1080);

    const fn bounds(left: i32, top: i32, right: i32, bottom: i32) -> Bounds {
        Bounds { left, top, right, bottom }
    }

    #[test]
    fn fills_space_right_of_cue_at_same_height() {
        assert_eq!(beside_rect(bounds(0, 50, 320, 900), LAPTOP), bounds(320, 50, 1512, 900));
    }

    #[test]
    fn stays_on_external_screen_with_cue() {
        assert_eq!(beside_rect(bounds(1512, 100, 1832, 950), EXTERNAL), bounds(1832, 100, 3432, 950));
        let left_of_primary = bounds(-1920, -73, 0, 982);
        assert_eq!(beside_rect(bounds(-1900, -60, -1580, 790), left_of_primary), bounds(-1580, -60, 0, 790));
    }

    #[test]
    fn avoids_menu_bar_and_dock() {
        assert_eq!(beside_rect(bounds(0, 0, 320, 982), LAPTOP), bounds(320, 37, 1512, 912));
    }

    #[test]
    fn keeps_usable_size_when_space_is_short() {
        // Cue 貼齊螢幕右緣，右側沒有空間。
        assert_eq!(beside_rect(bounds(1192, 50, 1512, 900), LAPTOP), bounds(1032, 50, 1512, 900));
        // Cue 大半在螢幕下緣之外。
        assert_eq!(beside_rect(bounds(0, 850, 320, 1700), LAPTOP), bounds(320, 592, 1512, 912));
    }

    #[test]
    fn never_exceeds_a_screen_smaller_than_minimum() {
        let tiny = bounds(0, 0, 400, 300);
        assert_eq!(beside_rect(bounds(0, 0, 320, 850), tiny), tiny);
    }
}
