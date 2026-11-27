//! macOS 原生選單列：App、編輯、顯示（含主題子選單）、視窗。
//!
//! 主題清單由前端提供（匯入的主題只有前端知道），每次清單或目前主題變動時整份重建。
//! 自訂項目被點擊時只把動作轉給主視窗，實際行為由前端決定。

use serde::{Deserialize, Serialize};
use tauri::menu::{
    AboutMetadata, CheckMenuItemBuilder, Menu, MenuBuilder, MenuEvent, MenuItemBuilder, Submenu, SubmenuBuilder,
    WINDOW_SUBMENU_ID,
};
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::config::is_valid_theme_id;
use crate::error::CueError;
use crate::window_state::MAIN_WINDOW;

/// 選單項目被點擊時送給主視窗的事件名稱，內容為 [`MenuAction`]。
pub const MENU_ACTION: &str = "menu-action";

const ID_PREFERENCES: &str = "preferences";
const ID_TOGGLE_LAYOUT: &str = "toggle-layout";
const ID_APPEARANCE: &str = "appearance-settings";
const THEME_ID_PREFIX: &str = "theme:";

/// 主題名稱在選單中的長度上限；名稱來自匯入的檔案，過長會把選單撐得很寬。
const THEME_NAME_MAX_CHARS: usize = 60;

/// 送給前端的選單動作。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "action", rename_all = "kebab-case")]
pub enum MenuAction {
    Preferences,
    ToggleLayout,
    #[serde(rename_all = "camelCase")]
    Theme {
        theme_id: String,
    },
    AppearanceSettings,
}

/// 主題子選單中的一個分組，順序即顯示順序；沒有主題的分組不顯示。
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ThemeMenuSection {
    pub label: String,
    pub themes: Vec<ThemeMenuEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ThemeMenuEntry {
    pub id: String,
    pub name: String,
}

/// 由選單項目 id 還原動作。內建項目（拷貝、結束等）的 id 不屬於任何動作，回傳 `None`。
pub fn parse_menu_id(id: &str) -> Option<MenuAction> {
    match id {
        ID_PREFERENCES => Some(MenuAction::Preferences),
        ID_TOGGLE_LAYOUT => Some(MenuAction::ToggleLayout),
        ID_APPEARANCE => Some(MenuAction::AppearanceSettings),
        _ => {
            let theme_id = id.strip_prefix(THEME_ID_PREFIX)?;
            is_valid_theme_id(theme_id).then(|| MenuAction::Theme { theme_id: theme_id.to_owned() })
        }
    }
}

fn theme_item_id(theme_id: &str) -> String {
    format!("{THEME_ID_PREFIX}{theme_id}")
}

/// 選單文字裡的 `&` 會被當成助記鍵標記而消失，要寫成 `&&` 才會原樣顯示。
/// 控制字元換成空白、過長時截斷，名稱一律當純文字。
pub fn menu_label(name: &str) -> String {
    let mut label = String::new();
    for c in name.trim().chars().take(THEME_NAME_MAX_CHARS) {
        match c {
            '&' => label.push_str("&&"),
            c if c.is_control() => label.push(' '),
            c => label.push(c),
        }
    }
    label
}

/// 主題 id 不合法時整份拒絕，不建出點了也無法套用的項目。
pub fn validate_sections(sections: &[ThemeMenuSection]) -> Result<(), CueError> {
    let all_valid = sections.iter().flat_map(|s| &s.themes).all(|t| is_valid_theme_id(&t.id));
    if all_valid {
        Ok(())
    } else {
        Err(CueError::InvalidTheme)
    }
}

/// 建立整份選單列。`current` 為目前主題 id，對應的項目打勾。
pub fn build<R: Runtime>(
    app: &AppHandle<R>,
    sections: &[ThemeMenuSection],
    current: Option<&str>,
) -> tauri::Result<Menu<R>> {
    MenuBuilder::new(app)
        .item(&app_submenu(app)?)
        .item(&edit_submenu(app)?)
        .item(&view_submenu(app, sections, current)?)
        .item(&window_submenu(app)?)
        .build()
}

/// 「結束 Cue」用系統的 terminate：不詢問、直接結束，Cue 結束時不碰任何終端機工作階段。
fn app_submenu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Submenu<R>> {
    let package = app.package_info();
    let about = AboutMetadata {
        name: Some(package.name.clone()),
        version: Some(package.version.to_string()),
        copyright: app.config().bundle.copyright.clone(),
        ..Default::default()
    };
    let preferences = MenuItemBuilder::with_id(ID_PREFERENCES, "偏好設定…").accelerator("CmdOrCtrl+,").build(app)?;
    SubmenuBuilder::new(app, "Cue")
        .about_with_text("關於 Cue", Some(about))
        .separator()
        .item(&preferences)
        .separator()
        .hide_with_text("隱藏 Cue")
        .hide_others_with_text("隱藏其他")
        .show_all_with_text("顯示全部")
        .separator()
        .quit_with_text("結束 Cue")
        .build()
}

/// 輸入框的 Cmd + Z／X／C／V／A 要靠這些系統項目才有作用；少了編輯選單，WebView 裡的快捷鍵全部失效。
fn edit_submenu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Submenu<R>> {
    SubmenuBuilder::new(app, "編輯")
        .undo_with_text("還原")
        .redo_with_text("重做")
        .separator()
        .cut_with_text("剪下")
        .copy_with_text("拷貝")
        .paste_with_text("貼上")
        .select_all_with_text("全選")
        .build()
}

fn view_submenu<R: Runtime>(
    app: &AppHandle<R>,
    sections: &[ThemeMenuSection],
    current: Option<&str>,
) -> tauri::Result<Submenu<R>> {
    SubmenuBuilder::new(app, "顯示")
        .text(ID_TOGGLE_LAYOUT, "切換寬版／窄版")
        .separator()
        .item(&theme_submenu(app, sections, current)?)
        .build()
}

fn theme_submenu<R: Runtime>(
    app: &AppHandle<R>,
    sections: &[ThemeMenuSection],
    current: Option<&str>,
) -> tauri::Result<Submenu<R>> {
    let mut menu = SubmenuBuilder::new(app, "主題");
    for section in sections.iter().filter(|s| !s.themes.is_empty()) {
        // 分組名稱以停用項目呈現，讓分隔線之間看得出是哪一組。
        let heading = MenuItemBuilder::new(menu_label(&section.label)).enabled(false).build(app)?;
        menu = menu.item(&heading);
        for theme in &section.themes {
            let item = CheckMenuItemBuilder::with_id(theme_item_id(&theme.id), menu_label(&theme.name))
                .checked(current == Some(theme.id.as_str()))
                .build(app)?;
            menu = menu.item(&item);
        }
        menu = menu.separator();
    }
    menu.text(ID_APPEARANCE, "外觀設定…").build()
}

/// 使用系統的視窗選單 id，macOS 才會在這裡自動列出已開啟的視窗。
fn window_submenu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Submenu<R>> {
    SubmenuBuilder::with_id(app, WINDOW_SUBMENU_ID, "視窗")
        .minimize_with_text("縮到最小")
        .maximize_with_text("縮放")
        .separator()
        .bring_all_to_front_with_text("將此程式所有視窗移至最前")
        .build()
}

/// 以新的主題清單重建選單列。
pub fn rebuild<R: Runtime>(
    app: &AppHandle<R>,
    sections: &[ThemeMenuSection],
    current: Option<&str>,
) -> Result<(), CueError> {
    validate_sections(sections)?;
    let menu = build(app, sections, current).map_err(menu_error)?;
    app.set_menu(menu).map_err(menu_error)?;
    Ok(())
}

fn menu_error(e: tauri::Error) -> CueError {
    CueError::Io(format!("無法建立選單：{e}"))
}

/// 把自訂項目的點擊轉給主視窗。勾選項目被點擊時系統會自行切換勾選，
/// 由前端套用主題後重建選單，勾選才會回到正確的主題。
pub fn handle_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    let Some(action) = parse_menu_id(event.id().as_ref()) else {
        return;
    };
    if app.get_webview_window(MAIN_WINDOW).is_none() {
        return;
    }
    if let Err(e) = app.emit_to(MAIN_WINDOW, MENU_ACTION, &action) {
        eprintln!("[cue] 無法送出 {MENU_ACTION}：{e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn section(label: &str, ids: &[&str]) -> ThemeMenuSection {
        ThemeMenuSection {
            label: label.into(),
            themes: ids.iter().map(|id| ThemeMenuEntry { id: (*id).into(), name: (*id).into() }).collect(),
        }
    }

    #[test]
    fn parses_custom_item_ids() {
        assert_eq!(parse_menu_id("preferences"), Some(MenuAction::Preferences));
        assert_eq!(parse_menu_id("toggle-layout"), Some(MenuAction::ToggleLayout));
        assert_eq!(parse_menu_id("appearance-settings"), Some(MenuAction::AppearanceSettings));
        assert_eq!(parse_menu_id(&theme_item_id("one-dark")), Some(MenuAction::Theme { theme_id: "one-dark".into() }));
    }

    #[test]
    fn ignores_builtin_and_malformed_ids() {
        for id in ["", "copy", "theme:", "theme:a b", "theme:../x", "preferences "] {
            assert_eq!(parse_menu_id(id), None, "{id:?}");
        }
    }

    #[test]
    fn serializes_action_for_frontend() {
        let theme = MenuAction::Theme { theme_id: "roast".into() };
        assert_eq!(serde_json::to_value(theme).unwrap(), serde_json::json!({ "action": "theme", "themeId": "roast" }));
        let toggle = serde_json::to_value(MenuAction::ToggleLayout).unwrap();
        assert_eq!(toggle, serde_json::json!({ "action": "toggle-layout" }));
        let appearance = serde_json::to_value(MenuAction::AppearanceSettings).unwrap();
        assert_eq!(appearance, serde_json::json!({ "action": "appearance-settings" }));
    }

    #[test]
    fn label_keeps_ampersand_and_drops_control_chars() {
        assert_eq!(menu_label("  Salt & Pepper "), "Salt && Pepper");
        assert_eq!(menu_label("a\nb\tc"), "a b c");
        assert_eq!(menu_label(&"長".repeat(THEME_NAME_MAX_CHARS + 5)).chars().count(), THEME_NAME_MAX_CHARS);
    }

    #[test]
    fn rejects_sections_with_invalid_theme_id() {
        assert_eq!(validate_sections(&[section("風格主題", &["paper", "roast"]), section("我的主題", &[])]), Ok(()));
        let bad = [section("風格主題", &["paper"]), section("我的主題", &["a/b"])];
        assert_eq!(validate_sections(&bad), Err(CueError::InvalidTheme));
    }

    #[test]
    fn section_payload_rejects_unknown_fields() {
        let ok: ThemeMenuSection =
            serde_json::from_str(r#"{"label":"經典配色","themes":[{"id":"nord","name":"Nord"}]}"#).unwrap();
        let expected = ThemeMenuSection {
            label: "經典配色".into(),
            themes: vec![ThemeMenuEntry { id: "nord".into(), name: "Nord".into() }],
        };
        assert_eq!(ok, expected);
        let extra = r#"{"label":"x","themes":[],"html":"<b>"}"#;
        assert!(serde_json::from_str::<ThemeMenuSection>(extra).is_err());
    }
}
