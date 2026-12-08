use crate::state::AppState;
use crate::store::{Note, NoteMeta, Settings};
use crate::{hotkeys, tray, windows};
use serde_json::Value;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_opener::OpenerExt as _;

type R<T> = Result<T, String>;

fn changed(app: &AppHandle) {
    let _ = app.emit("notes-changed", ());
}

#[tauri::command]
pub fn list_notes(st: State<AppState>) -> Vec<NoteMeta> {
    st.store.metas()
}

#[tauri::command]
pub fn get_note(st: State<AppState>, id: String) -> Option<Note> {
    st.store.get(&id)
}

#[tauri::command]
pub fn get_meta(st: State<AppState>, id: String) -> Option<NoteMeta> {
    st.store.get(&id).map(|n| NoteMeta::from(&n))
}

#[tauri::command]
pub fn save_content(st: State<AppState>, id: String, doc: Value, text: String) -> bool {
    st.store.set_content(&id, doc, text)
}

#[tauri::command]
pub fn set_color(app: AppHandle, st: State<AppState>, id: String, color: String) -> R<()> {
    let ok = color.len() == 7 && color.starts_with('#') && color[1..].chars().all(|c| c.is_ascii_hexdigit());
    if !ok {
        return Err("invalid color".into());
    }
    st.store.update(&id, |n| n.color = color);
    changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn set_pinned(app: AppHandle, id: String, pinned: bool) -> R<()> {
    windows::set_pinned(&app, &id, pinned);
    Ok(())
}

#[tauri::command]
pub async fn create_note(app: AppHandle) -> R<String> {
    Ok(windows::create_note(&app))
}

#[tauri::command]
pub async fn hide_note(app: AppHandle, id: String) -> R<()> {
    windows::hide_note(&app, &id);
    Ok(())
}

#[tauri::command]
pub async fn show_note(app: AppHandle, id: String) -> R<()> {
    windows::show_note(&app, &id)
}

#[tauri::command]
pub async fn trash_note(app: AppHandle, id: String) -> R<()> {
    windows::trash_note(&app, &id);
    Ok(())
}

#[tauri::command]
pub async fn restore_note(app: AppHandle, id: String) -> R<()> {
    windows::restore_note(&app, &id)
}

#[tauri::command]
pub async fn delete_forever(app: AppHandle, id: String) -> R<()> {
    windows::delete_forever(&app, &id);
    Ok(())
}

#[tauri::command]
pub async fn empty_trash(app: AppHandle) -> R<()> {
    let ids = app.state::<AppState>().store.ids_where(|n| n.trashed);
    for id in ids {
        windows::delete_forever(&app, &id);
    }
    Ok(())
}

#[tauri::command]
pub async fn note_ready(app: AppHandle, id: String) -> R<()> {
    windows::note_ready(&app, &id);
    Ok(())
}

#[tauri::command]
pub async fn manager_ready(app: AppHandle) -> R<()> {
    windows::manager_ready(&app);
    Ok(())
}

#[tauri::command]
pub async fn open_manager(app: AppHandle, tab: Option<String>) -> R<()> {
    windows::open_manager(&app, tab.as_deref());
    Ok(())
}

#[tauri::command]
pub fn get_settings(st: State<AppState>) -> Settings {
    st.store.settings()
}

/// Persist settings and apply side effects (hotkeys, autostart, pre-warm). Returns problems.
pub fn apply_settings(app: &AppHandle, new: Settings) -> Vec<String> {
    let st = app.state::<AppState>();
    let old = st.store.settings();
    st.store.set_settings(new.clone());
    let mut errors = Vec::new();
    if old.hotkeys != new.hotkeys {
        errors.extend(hotkeys::register(app, &new.hotkeys));
    }
    if old.autostart != new.autostart {
        let mgr = app.autolaunch();
        let res = if new.autostart { mgr.enable() } else { mgr.disable() };
        if let Err(e) = res {
            errors.push(format!("Start with Windows: {e}"));
        }
    }
    if let Some(items) = app.try_state::<tray::TrayItems>() {
        let _ = items.autostart.set_checked(new.autostart);
    }
    if old.prewarm != new.prewarm {
        if new.prewarm {
            windows::ensure_spare(app);
        } else {
            windows::drop_spare(app);
        }
    }
    let _ = app.emit("settings-changed", new);
    errors
}

#[tauri::command]
pub async fn set_settings(app: AppHandle, settings: Settings) -> R<Vec<String>> {
    Ok(apply_settings(&app, settings))
}

/// Raw-body command: the image bytes arrive as the request body, the extension as a header.
#[tauri::command]
pub async fn save_asset(req: Request<'_>, st: State<'_, AppState>) -> R<String> {
    let InvokeBody::Raw(data) = req.body() else {
        return Err("expected raw image bytes".into());
    };
    let ext = req.headers().get("x-ext").and_then(|v| v.to_str().ok()).unwrap_or("png");
    st.store.save_asset(data, ext).map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn open_url(app: AppHandle, url: String) -> R<()> {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("mailto:")) {
        return Err("unsupported link scheme".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}
