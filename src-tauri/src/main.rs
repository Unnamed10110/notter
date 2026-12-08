#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod hotkeys;
mod state;
mod store;
mod tray;
mod windows;

use state::{AppState, Ui};
use std::sync::Mutex;
use std::time::Duration;
use store::Store;
use tauri::{Manager, RunEvent};
use tauri_plugin_autostart::MacosLauncher;

fn main() {
    let app = tauri::Builder::default()
        // Must be first: a second launch just reveals the notes of the running instance.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            hotkeys::spawn(app, windows::show_all);
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let root = app.path().data_dir()?.join("Notter");
            let store = Store::load(root);
            // Let the webview load pasted images (and nothing else) through the asset protocol.
            if let Err(e) = app.asset_protocol_scope().allow_directory(store.assets_dir(), true) {
                eprintln!("notter: asset scope error: {e}");
            }
            app.manage(AppState { store, ui: Mutex::new(Ui::default()) });

            // Batched, atomic persistence off the UI path.
            let h = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_millis(500));
                h.state::<AppState>().store.flush();
            });

            tray::setup(app.handle())?;
            let hk = app.state::<AppState>().store.settings().hotkeys;
            for err in hotkeys::register(app.handle(), &hk) {
                eprintln!("notter: hotkey error: {err}");
            }

            hotkeys::spawn(app.handle(), |a| {
                windows::restore_all(a);
                std::thread::sleep(Duration::from_millis(800));
                windows::ensure_spare(a);
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_notes,
            commands::get_note,
            commands::get_meta,
            commands::save_content,
            commands::set_color,
            commands::set_pinned,
            commands::create_note,
            commands::hide_note,
            commands::show_note,
            commands::trash_note,
            commands::restore_note,
            commands::delete_forever,
            commands::empty_trash,
            commands::note_ready,
            commands::manager_ready,
            commands::open_manager,
            commands::get_settings,
            commands::set_settings,
            commands::save_asset,
            commands::open_url,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build Notter");

    app.run(|app, event| match event {
        // Living in the tray: never quit just because the last window went away.
        RunEvent::ExitRequested { api, code, .. } if code.is_none() => api.prevent_exit(),
        RunEvent::Exit => app.state::<AppState>().store.flush(),
        _ => {}
    });
}
