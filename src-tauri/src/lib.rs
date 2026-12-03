pub mod appearance;
pub mod arrange;
pub mod attribution;
pub mod commands;
pub mod config;
pub mod custom_themes;
pub mod discovery;
pub mod dispatch;
pub mod error;
pub mod git;
pub mod hook;
pub mod iterm2_api;
pub mod layout;
pub mod menu;
pub mod model;
pub mod notify;
pub mod osascript;
pub mod process;
pub mod registry;
pub mod screen;
pub mod shell;
pub mod state;
pub mod terminal;
pub mod theme_import;
pub mod vibrancy;
pub mod window_state;
pub mod windows;

use tauri::{Emitter, Manager, RunEvent};

use crate::git::GIT_BRANCH_CHANGED;
use crate::state::{lock, AppState};
use crate::vibrancy::Vibrancy;
use crate::window_state::{WindowTracker, MAIN_WINDOW};
use crate::windows::PrefsTracker;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .manage(AppState::load())
        .manage(WindowTracker::default())
        .manage(PrefsTracker::default())
        .manage(Vibrancy::default())
        .on_window_event(|window, event| {
            WindowTracker::handle_event(window, event);
            PrefsTracker::handle_event(window, event);
        })
        // 前端啟動後會帶著主題清單重建一次；在那之前主題子選單只有「外觀設定…」，其他選單已可使用。
        .menu(|app| menu::build(app, &[], None))
        .on_menu_event(menu::handle_event)
        .invoke_handler(tauri::generate_handler![
            commands::get_snapshot,
            commands::focus_session,
            commands::add_workspace,
            commands::classify_paths,
            commands::set_workspace_collapsed,
            commands::create_session,
            commands::split_zsh,
            commands::rename_session,
            commands::close_session,
            commands::set_as_workspace,
            commands::ignore_session,
            commands::remove_workspace,
            commands::dispatch_files,
            commands::get_theme_prefs,
            commands::set_theme_prefs,
            commands::set_opacity,
            commands::set_vibrancy,
            commands::toggle_layout,
            commands::get_screens,
            commands::arrange_beside_terminal,
            commands::send_to_screen2,
            commands::return_to_screen1,
            commands::recall_workspace,
            commands::merge_all_tabs,
            commands::merge_workspace_tabs,
            commands::tidy_tabs,
            commands::get_ui_prefs,
            commands::set_always_on_top,
            commands::set_sound_enabled,
            commands::set_notifications_enabled,
            commands::get_prefs_overview,
            commands::set_terminal_backend,
            commands::set_default_open_mode,
            commands::get_hook_script_path,
            commands::reveal_cue_dir,
            commands::list_custom_themes,
            commands::import_itermcolors,
            commands::rename_custom_theme,
            commands::delete_custom_theme,
            commands::rebuild_menu,
            commands::get_automation_denied,
            commands::open_automation_settings,
            commands::open_prefs,
            appearance::get_system_appearance,
            iterm2_api::link::get_iterm2_api_status,
        ])
        .setup(|app| {
            let state = app.state::<AppState>();
            if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
                let (saved, ui_prefs) = {
                    let config = lock(&state.config);
                    (config.window.clone(), config.ui_prefs())
                };
                window_state::restore(&window, &saved);
                if let Err(e) = window.set_always_on_top(ui_prefs.always_on_top) {
                    eprintln!("[cue] 無法套用視窗置頂：{e}");
                }
            }
            state.sync_git(&lock(&state.config));
            let handle = app.handle().clone();
            state.git.start(move |change| {
                if let Err(e) = handle.emit(GIT_BRANCH_CHANGED, &change) {
                    eprintln!("[cue] 無法送出 {GIT_BRANCH_CHANGED}：{e}");
                }
            });
            appearance::watch(app.handle().clone());
            screen::watch(app.handle().clone());
            discovery::spawn(app.handle().clone());
            iterm2_api::spawn(app.handle().clone());
            notify::init(app.handle());
            hook::install_script::install();
            hook::start(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|handle, event| {
        // 結束前補存視窗位置（debounce 可能還沒到），再寫完尚未寫入的設定。不關閉任何終端機工作階段。
        if let RunEvent::Exit = event {
            window_state::save_now(handle);
            windows::save_now(handle);
            handle.state::<AppState>().flush_config();
            hook::remove_socket();
        }
    });
}
