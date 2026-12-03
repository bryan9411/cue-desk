//! 終端機視窗的排列位置。座標一律是 AppleScript 座標（點，主螢幕左上角為原點、y 向下）。

use tauri::AppHandle;

use crate::error::CueError;
use crate::model::Bounds;
use crate::registry::SessionNode;
use crate::screen::{self, ScreenInfo};

/// 終端機視窗至少保留的大小；Cue 旁邊空間不足時寧可與 Cue 重疊，也不把視窗壓到無法使用。
const MIN_WIDTH: i32 = 480;
const MIN_HEIGHT: i32 = 320;

/// 疊放時相鄰視窗向右下錯開的距離，讓後面視窗的標題列露出來。
const CASCADE_STEP: i32 = 24;

/// Cue 目前位置旁邊的並排位置。會等主執行緒回應，呼叫時不可持有主執行緒會用到的鎖。
pub fn beside_cue(app: &AppHandle) -> Result<Bounds, CueError> {
    let cue_window = screen::cue_window_rect_as(app)?;
    let screens = screen::screens(app)?;
    let screen = screen::screen_containing(cue_window, &screens)
        .or(screens.first())
        .ok_or(CueError::ObjectNotFound)?;
    Ok(beside_rect(cue_window, screen.visible_as))
}

/// 「送到螢幕 2」的位置：滿版放在第一個非主螢幕。執行緒限制同 [`beside_cue`]。
pub fn on_screen2(app: &AppHandle) -> Result<Bounds, CueError> {
    screen2_rect(&screen::screens(app)?).ok_or(CueError::NoSecondScreen)
}

/// 「收回螢幕 1」的位置。執行緒限制同 [`beside_cue`]。
pub fn on_screen1(app: &AppHandle) -> Result<Bounds, CueError> {
    let cue_window = screen::cue_window_rect_as(app)?;
    screen1_rect(cue_window, &screen::screens(app)?).ok_or(CueError::ObjectNotFound)
}

/// 工作階段所在的視窗是否還有其他分頁。同一分頁的分割窗格不算。
pub fn shares_window_with_other_tabs(session: &SessionNode, nodes: &[SessionNode]) -> bool {
    nodes
        .iter()
        .any(|n| n.alive && n.window_id == session.window_id && n.tab_index != session.tab_index)
}

fn screen2_rect(screens: &[ScreenInfo]) -> Option<Bounds> {
    screens.iter().find(|s| !s.is_primary).map(|s| s.visible_as)
}

/// Cue 在主螢幕時放在 Cue 旁邊；不在時沒有東西可並排，改放主螢幕右側三分之二。
fn screen1_rect(cue_window: Bounds, screens: &[ScreenInfo]) -> Option<Bounds> {
    let visible = screens.iter().find(|s| s.is_primary)?.visible_as;
    let cue_on_primary = screen::screen_containing(cue_window, screens).is_some_and(|s| s.is_primary);
    Some(if cue_on_primary {
        beside_rect(cue_window, visible)
    } else {
        Bounds { left: visible.left + (visible.right - visible.left) / 3, ..visible }
    })
}

/// Cue 右側、與 Cue 同高，向右填滿 `visible`（Cue 所在螢幕的可用範圍），且不超出該範圍。
pub fn beside_rect(cue_window: Bounds, visible: Bounds) -> Bounds {
    let (left, right) = fit_span((cue_window.right, visible.right), (visible.left, visible.right), MIN_WIDTH);
    let (top, bottom) = fit_span((cue_window.top, cue_window.bottom), (visible.top, visible.bottom), MIN_HEIGHT);
    Bounds { left, top, right, bottom }
}

/// 把 `count` 個視窗疊放在 `area` 內，由後到前依序向右下錯開。
///
/// 每個視窗同樣大小，並縮小到全部錯開後仍不超出 `area`；視窗太多時縮小錯開距離，保留最小可用大小。
pub fn cascade(area: Bounds, count: usize) -> Vec<Bounds> {
    let count = i32::try_from(count).unwrap_or(i32::MAX);
    let gaps = (count - 1).max(1);
    let spare = (area.right - area.left - MIN_WIDTH).min(area.bottom - area.top - MIN_HEIGHT).max(0);
    let step = CASCADE_STEP.min(spare / gaps);
    let total = step * (count - 1);
    (0..count)
        .map(|i| step * i)
        .map(|offset| Bounds {
            left: area.left + offset,
            top: area.top + offset,
            right: area.right - total + offset,
            bottom: area.bottom - total + offset,
        })
        .collect()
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
    use crate::model::{SessionKey, SessionKind, Status};

    /// Retina 筆電主螢幕（1512×982 點）扣掉選單列與 Dock。
    const LAPTOP: Bounds = bounds(0, 37, 1512, 912);
    /// 主螢幕右側的一般解析度外接螢幕（1920×1080 點）扣掉選單列。
    const EXTERNAL: Bounds = bounds(1512, 25, 3432, 1080);

    const fn bounds(left: i32, top: i32, right: i32, bottom: i32) -> Bounds {
        Bounds { left, top, right, bottom }
    }

    fn screen(index: usize, frame_as: Bounds, visible_as: Bounds) -> ScreenInfo {
        ScreenInfo { index, is_primary: index == 0, frame_as, visible_as, scale: 1.0 }
    }

    fn laptop_and_external() -> [ScreenInfo; 2] {
        [screen(0, bounds(0, 0, 1512, 982), LAPTOP), screen(1, bounds(1512, 0, 3432, 1080), EXTERNAL)]
    }

    fn pane(id: &str, window_id: i64, tab_index: u32) -> SessionNode {
        SessionNode {
            id: format!("iterm2:{id}"),
            key: SessionKey::Iterm2 { unique_id: id.into() },
            kind: SessionKind::Zsh,
            status: Status::Idle,
            workspace_id: None,
            cwd: None,
            tty: String::new(),
            label: None,
            default_name: "zsh".into(),
            location_hint: String::new(),
            window_id,
            window_index: 1,
            tab_index,
            alive: true,
            hook: Default::default(),
        }
    }

    #[test]
    fn screen2_is_filled_by_first_secondary_screen() {
        let [laptop, external] = laptop_and_external();
        let third = screen(2, bounds(3432, 0, 5352, 1080), bounds(3432, 25, 5352, 1080));
        assert_eq!(screen2_rect(&[laptop.clone(), external, third]), Some(EXTERNAL));
        assert_eq!(screen2_rect(&[laptop]), None);
    }

    #[test]
    fn returns_beside_cue_when_cue_is_on_primary() {
        let cue = bounds(0, 50, 320, 900);
        assert_eq!(screen1_rect(cue, &laptop_and_external()), Some(beside_rect(cue, LAPTOP)));
    }

    #[test]
    fn returns_to_right_two_thirds_when_cue_is_elsewhere() {
        let right_two_thirds = Some(bounds(504, 37, 1512, 912));
        assert_eq!(screen1_rect(bounds(1512, 100, 1832, 950), &laptop_and_external()), right_two_thirds);
        assert_eq!(screen1_rect(bounds(9000, 100, 9320, 950), &laptop_and_external()), right_two_thirds, "螢幕外");
        assert_eq!(screen1_rect(bounds(0, 50, 320, 900), &[]), None);
    }

    #[test]
    fn only_other_tabs_of_same_window_count() {
        let session = pane("A", 10, 1);
        let split_in_same_tab = pane("B", 10, 1);
        let other_window = pane("C", 20, 2);
        let mut nodes = vec![session.clone(), split_in_same_tab, other_window];
        assert!(!shares_window_with_other_tabs(&session, &nodes));
        nodes.push(pane("D", 10, 2));
        assert!(shares_window_with_other_tabs(&session, &nodes));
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
    fn cascade_offsets_windows_of_equal_size_within_area() {
        let area = bounds(320, 50, 1512, 900);
        assert_eq!(cascade(area, 0), []);
        assert_eq!(cascade(area, 1), [area]);
        assert_eq!(
            cascade(area, 3),
            [bounds(320, 50, 1464, 852), bounds(344, 74, 1488, 876), bounds(368, 98, 1512, 900)]
        );
    }

    #[test]
    fn cascade_tightens_when_there_are_many_windows() {
        let area = bounds(320, 50, 1512, 900);
        let windows = cascade(area, 60);
        assert_eq!(windows.len(), 60);
        for w in &windows {
            assert!(w.left >= area.left && w.top >= area.top && w.right <= area.right && w.bottom <= area.bottom);
            assert!(w.right - w.left >= MIN_WIDTH && w.bottom - w.top >= MIN_HEIGHT);
        }
        assert!(windows[1].top > windows[0].top, "仍應錯開");

        let tiny = bounds(0, 0, 400, 300);
        assert_eq!(cascade(tiny, 2), [tiny, tiny], "空間不足時直接重疊");
    }

    #[test]
    fn never_exceeds_a_screen_smaller_than_minimum() {
        let tiny = bounds(0, 0, 400, 300);
        assert_eq!(beside_rect(bounds(0, 0, 320, 850), tiny), tiny);
    }
}
