use crate::store::Hotkeys;
use crate::windows;
use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

/// Run `f` on a worker thread: window creation must never happen inside an event callback.
pub fn spawn(app: &AppHandle, f: impl FnOnce(&AppHandle) + Send + 'static) {
    let app = app.clone();
    std::thread::spawn(move || f(&app));
}

/// (Re)register all global hotkeys. Returns human-readable errors for combos that failed
/// (typically because another program already owns them).
pub fn register(app: &AppHandle, hk: &Hotkeys) -> Vec<String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut errors = Vec::new();
    let table: [(&str, &str); 4] = [
        ("toggle_current", hk.toggle_current.as_str()),
        ("toggle_all", hk.toggle_all.as_str()),
        ("new_note", hk.new_note.as_str()),
        ("manager", hk.manager.as_str()),
    ];
    for (action, combo) in table {
        if combo.trim().is_empty() {
            continue;
        }
        let res = gs.on_shortcut(combo, move |app, _shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            spawn(app, move |app| match action {
                "toggle_current" => windows::toggle_current(app),
                "toggle_all" => windows::toggle_all(app),
                "new_note" => {
                    windows::create_note(app);
                }
                _ => windows::open_manager(app, None),
            });
        });
        if let Err(e) = res {
            errors.push(format!("{combo}: {e}"));
        }
    }
    errors
}
