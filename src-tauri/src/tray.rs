use crate::hotkeys::spawn;
use crate::{commands, windows};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

pub struct TrayItems {
    pub autostart: CheckMenuItem<Wry>,
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let autostart_on = app.state::<crate::state::AppState>().store.settings().autostart;
    let new = MenuItem::with_id(app, "new", "New note", true, None::<&str>)?;
    let toggle = MenuItem::with_id(app, "toggle", "Show / hide all notes", true, None::<&str>)?;
    let manager = MenuItem::with_id(app, "manager", "All notes…", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(app, "autostart", "Start with Windows", true, autostart_on, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Notter", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&new, &toggle, &manager, &sep1, &settings, &autostart, &sep2, &quit])?;

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Notter")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            "new" => spawn(app, |a| {
                windows::create_note(a);
            }),
            "toggle" => spawn(app, windows::toggle_all),
            "manager" => spawn(app, |a| windows::open_manager(a, None)),
            "settings" => spawn(app, |a| windows::open_manager(a, Some("settings"))),
            "autostart" => spawn(app, |a| {
                let mut s = a.state::<crate::state::AppState>().store.settings();
                s.autostart = !s.autostart;
                commands::apply_settings(a, s);
            }),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                spawn(tray.app_handle(), windows::toggle_all);
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    app.manage(TrayItems { autostart });
    Ok(())
}
