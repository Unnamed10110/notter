//! Note / manager window lifecycle. Everything here may create windows, so call it from a
//! non-main thread or an async command (never from a sync command on Windows).

use crate::state::AppState;
use crate::store::{new_id, Note};
use tauri::window::Color;
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

const NOTE_W: f64 = 320.0;
const NOTE_H: f64 = 380.0;

pub fn label(id: &str) -> String {
    format!("note-{id}")
}

fn hex_rgb(hex: &str) -> (u8, u8, u8) {
    let h = hex.trim_start_matches('#');
    if h.len() == 6 {
        if let Ok(v) = u32::from_str_radix(h, 16) {
            return ((v >> 16) as u8, (v >> 8) as u8, v as u8);
        }
    }
    (255, 241, 168)
}

fn on_screen(app: &AppHandle, x: i32, y: i32) -> bool {
    app.available_monitors()
        .map(|ms| {
            ms.iter().any(|m| {
                let (p, s) = (m.position(), m.size());
                x >= p.x - 20 && y >= p.y - 20 && x < p.x + s.width as i32 - 80 && y < p.y + s.height as i32 - 80
            })
        })
        .unwrap_or(true)
}

fn note_window_count(app: &AppHandle) -> usize {
    app.webview_windows().keys().filter(|k| k.starts_with("note-")).count()
}

fn build(app: &AppHandle, id: &str, note: Option<&Note>) -> tauri::Result<WebviewWindow> {
    let st = app.state::<AppState>();
    let (color, w, h, pinned) = match note {
        Some(n) => (n.color.clone(), n.w, n.h, n.pinned),
        None => (st.store.settings().default_color, NOTE_W, NOTE_H, false),
    };
    let url = match note {
        Some(_) => format!("note.html?id={id}"),
        None => format!("note.html?id={id}&spare=1"),
    };
    let (r, g, b) = hex_rgb(&color);
    let win = WebviewWindowBuilder::new(app, label(id), WebviewUrl::App(url.into()))
        // unique title: window-placement tools (PersistentWindows, FancyZones...) key on it
        .title(format!("Notter note {id}"))
        .inner_size(w.max(220.0), h.max(140.0))
        .min_inner_size(220.0, 140.0)
        .decorations(false)
        .shadow(true)
        .resizable(true)
        .skip_taskbar(true)
        .visible(false)
        .always_on_top(pinned)
        .disable_drag_drop_handler() // lets HTML5 file drops (images) reach the page
        .background_color(Color(r, g, b, 255))
        .build()?;

    if let Some(n) = note {
        match n.x.zip(n.y) {
            Some((x, y)) if on_screen(app, x, y) => {
                let _ = win.set_position(PhysicalPosition::new(x, y));
            }
            _ => {
                let k = (note_window_count(app) % 10) as i32;
                let _ = win.set_position(PhysicalPosition::new(140 + k * 34, 120 + k * 34));
            }
        }
    }
    let (app2, id2) = (app.clone(), id.to_string());
    win.on_window_event(move |ev| on_note_event(&app2, &id2, ev));
    Ok(win)
}

fn on_note_event(app: &AppHandle, id: &str, ev: &WindowEvent) {
    let st = app.state::<AppState>();
    match ev {
        WindowEvent::Moved(p) if p.x > -30000 && p.y > -30000 => {
            st.store.update(id, |n| {
                n.x = Some(p.x);
                n.y = Some(p.y);
            });
        }
        WindowEvent::Resized(s) if s.width > 0 && s.height > 0 => {
            let sf = app.get_webview_window(&label(id)).and_then(|w| w.scale_factor().ok()).unwrap_or(1.0);
            st.store.update(id, |n| {
                n.w = s.width as f64 / sf;
                n.h = s.height as f64 / sf;
            });
        }
        WindowEvent::Focused(true) => {
            st.ui.lock().unwrap().last_focused = Some(id.to_string());
        }
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            hide_note(app, id);
        }
        _ => {}
    }
}

fn changed(app: &AppHandle) {
    let _ = app.emit("notes-changed", ());
}

/// Pre-build one hidden note window so "new note" appears instantly.
pub fn ensure_spare(app: &AppHandle) {
    let st = app.state::<AppState>();
    if !st.store.settings().prewarm {
        return;
    }
    let id = {
        let mut ui = st.ui.lock().unwrap();
        if ui.spare.is_some() {
            return;
        }
        let id = new_id();
        ui.spare = Some(id.clone());
        id
    };
    if let Err(e) = build(app, &id, None) {
        eprintln!("notter: could not pre-warm window: {e}");
        st.ui.lock().unwrap().spare = None;
    }
}

/// Drop the pre-warmed window (when pre-warming gets disabled).
pub fn drop_spare(app: &AppHandle) {
    let st = app.state::<AppState>();
    let id = st.ui.lock().unwrap().spare.take();
    if let Some(w) = id.and_then(|id| app.get_webview_window(&label(&id))) {
        let _ = w.destroy();
    }
}

/// Create windows for every note that should be visible at startup.
pub fn restore_all(app: &AppHandle) {
    let st = app.state::<AppState>();
    let ids = st.store.ids_where(|n| n.visible && !n.trashed);
    if ids.is_empty() && !st.store.any_active() {
        create_note(app);
        return;
    }
    for id in ids {
        if let Some(n) = st.store.get(&id) {
            if let Err(e) = build(app, &id, Some(&n)) {
                eprintln!("notter: could not open note {id}: {e}");
            }
        }
    }
}

pub fn create_note(app: &AppHandle) -> String {
    let st = app.state::<AppState>();
    let settings = st.store.settings();
    let spare = st.ui.lock().unwrap().spare.take();
    let id = spare.clone().unwrap_or_else(new_id);

    // Offset from the note the user was just looking at, like Windows Sticky Notes does.
    let anchor = st
        .ui
        .lock()
        .unwrap()
        .last_focused
        .clone()
        .and_then(|l| st.store.get(&l))
        .and_then(|n| n.x.zip(n.y));
    let (x, y) = match anchor {
        Some((x, y)) if on_screen(app, x + 36, y + 36) => (Some(x + 36), Some(y + 36)),
        _ => {
            let k = (note_window_count(app) % 10) as i32;
            (Some(140 + k * 34), Some(120 + k * 34))
        }
    };
    st.store.insert(Note { id: id.clone(), color: settings.default_color.clone(), x, y, ..Default::default() });
    st.ui.lock().unwrap().focus_on_ready = Some(id.clone());

    let existing = spare.as_ref().and_then(|_| app.get_webview_window(&label(&id)));
    match existing {
        Some(w) => {
            let _ = w.set_size(LogicalSize::new(NOTE_W, NOTE_H));
            if let Some((x, y)) = x.zip(y) {
                let _ = w.set_position(PhysicalPosition::new(x, y));
            }
            let _ = app.emit_to(label(&id), "note-activate", ());
        }
        None => {
            let note = st.store.get(&id);
            if let Err(e) = build(app, &id, note.as_ref()) {
                eprintln!("notter: could not create note window: {e}");
            }
        }
    }
    changed(app);
    let app2 = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(500));
        ensure_spare(&app2);
    });
    id
}

/// Called by a note page once it has rendered; this is when the hidden window is revealed.
pub fn note_ready(app: &AppHandle, id: &str) {
    let st = app.state::<AppState>();
    let Some(note) = st.store.get(id) else { return };
    if note.trashed {
        return;
    }
    let (focus, all_hidden) = {
        let mut ui = st.ui.lock().unwrap();
        let focus = ui.focus_on_ready.as_deref() == Some(id);
        if focus {
            ui.focus_on_ready = None;
        }
        (focus, ui.all_hidden)
    };
    if note.visible && (!all_hidden || focus) {
        if let Some(w) = app.get_webview_window(&label(id)) {
            let _ = w.show();
            if focus {
                let _ = w.set_focus();
            }
        }
    }
}

pub fn hide_note(app: &AppHandle, id: &str) {
    let st = app.state::<AppState>();
    st.store.update(id, |n| n.visible = false);
    if let Some(w) = app.get_webview_window(&label(id)) {
        let _ = w.hide();
    }
    changed(app);
}

pub fn show_note(app: &AppHandle, id: &str) -> Result<(), String> {
    let st = app.state::<AppState>();
    let note = st.store.get(id).ok_or("note not found")?;
    if note.trashed {
        return Err("note is in the trash".into());
    }
    st.store.update(id, |n| n.visible = true);
    match app.get_webview_window(&label(id)) {
        Some(w) => {
            let _ = w.show();
            let _ = w.set_focus();
        }
        None => {
            st.ui.lock().unwrap().focus_on_ready = Some(id.to_string());
            let note = st.store.get(id);
            build(app, id, note.as_ref()).map_err(|e| e.to_string())?;
        }
    }
    changed(app);
    Ok(())
}

fn close_window(app: &AppHandle, id: &str) {
    if let Some(w) = app.get_webview_window(&label(id)) {
        let _ = w.destroy();
    }
    let st = app.state::<AppState>();
    let mut ui = st.ui.lock().unwrap();
    if ui.last_focused.as_deref() == Some(id) {
        ui.last_focused = None;
    }
}

pub fn trash_note(app: &AppHandle, id: &str) {
    let st = app.state::<AppState>();
    st.store.update(id, |n| {
        n.trashed = true;
        n.visible = false;
    });
    close_window(app, id);
    changed(app);
}

pub fn restore_note(app: &AppHandle, id: &str) -> Result<(), String> {
    let st = app.state::<AppState>();
    st.store.update(id, |n| {
        n.trashed = false;
        n.updated = crate::store::now_ms();
    });
    show_note(app, id)
}

pub fn delete_forever(app: &AppHandle, id: &str) {
    close_window(app, id);
    app.state::<AppState>().store.remove(id);
    changed(app);
}

pub fn set_pinned(app: &AppHandle, id: &str, pinned: bool) {
    app.state::<AppState>().store.update(id, |n| n.pinned = pinned);
    if let Some(w) = app.get_webview_window(&label(id)) {
        let _ = w.set_always_on_top(pinned);
    }
    changed(app);
}

/// Hotkey: hide or show the note the user last worked in.
pub fn toggle_current(app: &AppHandle) {
    let st = app.state::<AppState>();
    let last = st.ui.lock().unwrap().last_focused.clone();
    let target = last
        .filter(|id| st.store.get(id).map_or(false, |n| !n.trashed))
        .or_else(|| st.store.metas().into_iter().find(|m| !m.trashed).map(|m| m.id));
    let Some(id) = target else {
        create_note(app);
        return;
    };
    let showing = app.get_webview_window(&label(&id)).and_then(|w| w.is_visible().ok()).unwrap_or(false);
    if showing {
        hide_note(app, &id);
    } else {
        let _ = show_note(app, &id);
    }
}

/// Hotkey / tray click: hide every note window, or bring them all back.
pub fn toggle_all(app: &AppHandle) {
    let st = app.state::<AppState>();
    let any_visible = app
        .webview_windows()
        .iter()
        .any(|(k, w)| k.starts_with("note-") && w.is_visible().unwrap_or(false));
    let all_hidden = st.ui.lock().unwrap().all_hidden;
    if any_visible && !all_hidden {
        for (k, w) in app.webview_windows() {
            if k.starts_with("note-") {
                let _ = w.hide();
            }
        }
        st.ui.lock().unwrap().all_hidden = true;
        return;
    }
    show_all(app);
}

/// Bring every visible-flagged note back (or the latest / a fresh one if none are flagged).
pub fn show_all(app: &AppHandle) {
    let st = app.state::<AppState>();
    st.ui.lock().unwrap().all_hidden = false;
    let ids = st.store.ids_where(|n| n.visible && !n.trashed);
    if ids.is_empty() {
        // Nothing was marked visible: bring back the latest note, or start a fresh one.
        match st.store.metas().into_iter().find(|m| !m.trashed) {
            Some(m) => {
                let _ = show_note(app, &m.id);
            }
            None => {
                create_note(app);
            }
        }
        return;
    }
    let focus = st.ui.lock().unwrap().last_focused.clone();
    for id in ids {
        match app.get_webview_window(&label(&id)) {
            Some(w) => {
                let _ = w.show();
                if focus.as_deref() == Some(id.as_str()) {
                    let _ = w.set_focus();
                }
            }
            None => {
                if focus.as_deref() == Some(id.as_str()) {
                    st.ui.lock().unwrap().focus_on_ready = Some(id.clone());
                }
                let note = st.store.get(&id);
                let _ = build(app, &id, note.as_ref());
            }
        }
    }
}

pub fn open_manager(app: &AppHandle, tab: Option<&str>) {
    if let Some(w) = app.get_webview_window("manager") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        if let Some(t) = tab {
            let _ = app.emit_to("manager", "manager-goto", t);
        }
        return;
    }
    let url = match tab {
        Some(t) => format!("manager.html#{t}"),
        None => "manager.html".to_string(),
    };
    let dark = app.state::<AppState>().store.settings().theme == "dark";
    let bg = if dark { Color(28, 28, 30, 255) } else { Color(250, 250, 251, 255) };
    if let Err(e) = WebviewWindowBuilder::new(app, "manager", WebviewUrl::App(url.into()))
        .title("Notter")
        .inner_size(860.0, 620.0)
        .min_inner_size(600.0, 440.0)
        .center()
        .visible(false)
        .background_color(bg)
        .build()
    {
        eprintln!("notter: could not open manager: {e}");
    }
}

pub fn manager_ready(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("manager") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}
