//! Persistence: notes (one JSON file each), settings and content-addressed image assets.
//! All state is kept in memory; writes are atomic (tmp + rename) and batched by a flusher thread.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::hash_map::RandomState;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::hash::{BuildHasher, Hasher};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

static COUNTER: AtomicU64 = AtomicU64::new(0);

pub fn new_id() -> String {
    let rnd = RandomState::new().build_hasher().finish();
    let c = COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{:x}{:04x}{:04x}", now_ms(), (rnd & 0xffff) as u16, c as u16)
}

// ---------------------------------------------------------------- models

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub title: String,
    pub doc: Value,
    pub text: String,
    pub color: String,
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub w: f64,
    pub h: f64,
    pub pinned: bool,
    pub visible: bool,
    pub trashed: bool,
    pub created: u64,
    pub updated: u64,
}

impl Default for Note {
    fn default() -> Self {
        let now = now_ms();
        Note {
            id: String::new(),
            title: String::new(),
            doc: Value::Null,
            text: String::new(),
            color: "#FFF1A8".into(),
            x: None,
            y: None,
            w: 320.0,
            h: 380.0,
            pinned: false,
            visible: true,
            trashed: false,
            created: now,
            updated: now,
        }
    }
}

/// Lightweight projection sent to list views (no document body).
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NoteMeta {
    pub id: String,
    pub title: String,
    pub text: String,
    pub color: String,
    pub pinned: bool,
    pub visible: bool,
    pub trashed: bool,
    pub created: u64,
    pub updated: u64,
}

impl From<&Note> for NoteMeta {
    fn from(n: &Note) -> Self {
        NoteMeta {
            id: n.id.clone(),
            title: n.title.clone(),
            text: n.text.chars().take(4000).collect(),
            color: n.color.clone(),
            pinned: n.pinned,
            visible: n.visible,
            trashed: n.trashed,
            created: n.created,
            updated: n.updated,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Hotkeys {
    pub toggle_current: String,
    pub toggle_all: String,
    pub new_note: String,
    pub manager: String,
}

impl Default for Hotkeys {
    fn default() -> Self {
        Hotkeys {
            toggle_current: "Ctrl+Alt+H".into(),
            toggle_all: "Ctrl+Alt+Shift+H".into(),
            new_note: "Ctrl+Alt+N".into(),
            manager: "Ctrl+Alt+M".into(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub theme: String,
    pub default_color: String,
    pub palette: Vec<String>,
    pub font_family: String,
    pub font_size: u32,
    pub prewarm: bool,
    pub autostart: bool,
    pub hotkeys: Hotkeys,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            theme: "system".into(),
            default_color: "#FFF1A8".into(),
            palette: [
                "#FFF1A8", "#FFC8DD", "#BDE0FE", "#C7F2C4", "#DCC9F7", "#FFD3A5", "#B5EAEA", "#E4E4E7",
            ]
            .iter()
            .map(|s| s.to_string())
            .collect(),
            font_family: "system".into(),
            font_size: 15,
            prewarm: true,
            autostart: false,
            hotkeys: Hotkeys::default(),
        }
    }
}

// ---------------------------------------------------------------- helpers

/// Title = first non-empty line of the plain text, capped at 60 chars.
pub fn derive_title(text: &str) -> String {
    text.lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .map(|l| l.chars().take(60).collect())
        .unwrap_or_default()
}

pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, bytes)?;
    fs::rename(&tmp, path)
}

/// 128-bit content hash (two independent FNV-1a lanes) rendered as hex; plenty for dedupe.
fn content_hash(data: &[u8]) -> String {
    let (mut a, mut b) = (0xcbf29ce484222325u64, 0x84222325cbf29ce4u64);
    for &byte in data {
        a = (a ^ byte as u64).wrapping_mul(0x100000001b3);
        b = (b ^ byte as u64).wrapping_mul(0x100000001b3).rotate_left(5);
    }
    format!("{:016x}{:016x}", a, b ^ data.len() as u64)
}

fn safe_id(id: &str) -> bool {
    !id.is_empty() && id.len() < 64 && id.chars().all(|c| c.is_ascii_alphanumeric())
}

// ---------------------------------------------------------------- store

pub struct Store {
    pub root: PathBuf,
    notes: Mutex<HashMap<String, Note>>,
    settings: Mutex<Settings>,
    dirty: Mutex<HashSet<String>>,
}

impl Store {
    pub fn load(root: PathBuf) -> Store {
        let _ = fs::create_dir_all(root.join("notes"));
        let _ = fs::create_dir_all(root.join("assets"));
        let mut notes = HashMap::new();
        if let Ok(rd) = fs::read_dir(root.join("notes")) {
            for e in rd.flatten() {
                let p = e.path();
                if p.extension().and_then(|s| s.to_str()) != Some("json") {
                    continue;
                }
                match fs::read(&p).ok().and_then(|b| serde_json::from_slice::<Note>(&b).ok()) {
                    Some(n) if safe_id(&n.id) => {
                        notes.insert(n.id.clone(), n);
                    }
                    _ => eprintln!("notter: skipping unreadable note {:?}", p),
                }
            }
        }
        let settings = fs::read(root.join("settings.json"))
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        Store { root, notes: Mutex::new(notes), settings: Mutex::new(settings), dirty: Mutex::new(HashSet::new()) }
    }

    pub fn assets_dir(&self) -> PathBuf {
        self.root.join("assets")
    }

    fn note_path(&self, id: &str) -> PathBuf {
        self.root.join("notes").join(format!("{id}.json"))
    }

    // ---- settings
    pub fn settings(&self) -> Settings {
        self.settings.lock().unwrap().clone()
    }

    pub fn set_settings(&self, s: Settings) {
        *self.settings.lock().unwrap() = s.clone();
        if let Ok(b) = serde_json::to_vec_pretty(&s) {
            let _ = write_atomic(&self.root.join("settings.json"), &b);
        }
    }

    // ---- notes
    pub fn get(&self, id: &str) -> Option<Note> {
        self.notes.lock().unwrap().get(id).cloned()
    }

    pub fn insert(&self, n: Note) {
        let id = n.id.clone();
        self.notes.lock().unwrap().insert(id.clone(), n);
        self.dirty.lock().unwrap().insert(id);
    }

    /// Mutate a note in place and mark it dirty. Returns false if the note does not exist.
    pub fn update<F: FnOnce(&mut Note)>(&self, id: &str, f: F) -> bool {
        let found = {
            let mut notes = self.notes.lock().unwrap();
            match notes.get_mut(id) {
                Some(n) => {
                    f(n);
                    true
                }
                None => false,
            }
        };
        if found {
            self.dirty.lock().unwrap().insert(id.to_string());
        }
        found
    }

    pub fn set_content(&self, id: &str, doc: Value, text: String) -> bool {
        self.update(id, |n| {
            n.title = derive_title(&text);
            n.doc = doc;
            n.text = text;
            n.updated = now_ms();
        })
    }

    pub fn remove(&self, id: &str) {
        self.notes.lock().unwrap().remove(id);
        self.dirty.lock().unwrap().remove(id);
        if safe_id(id) {
            let _ = fs::remove_file(self.note_path(id));
        }
    }

    pub fn metas(&self) -> Vec<NoteMeta> {
        let mut v: Vec<NoteMeta> = self.notes.lock().unwrap().values().map(NoteMeta::from).collect();
        v.sort_by(|a, b| b.updated.cmp(&a.updated));
        v
    }

    pub fn ids_where<F: Fn(&Note) -> bool>(&self, f: F) -> Vec<String> {
        self.notes.lock().unwrap().values().filter(|n| f(n)).map(|n| n.id.clone()).collect()
    }

    pub fn any_active(&self) -> bool {
        self.notes.lock().unwrap().values().any(|n| !n.trashed)
    }

    /// Write every dirty note to disk. Cheap no-op when nothing changed.
    pub fn flush(&self) {
        let ids: Vec<String> = self.dirty.lock().unwrap().drain().collect();
        for id in ids {
            if let Some(n) = self.get(&id) {
                if let Ok(b) = serde_json::to_vec(&n) {
                    if let Err(e) = write_atomic(&self.note_path(&id), &b) {
                        eprintln!("notter: failed to save {id}: {e}");
                        self.dirty.lock().unwrap().insert(id);
                    }
                }
            }
        }
    }

    // ---- assets
    pub fn save_asset(&self, data: &[u8], ext: &str) -> Result<PathBuf, String> {
        let ext = match ext.to_ascii_lowercase().as_str() {
            "png" => "png",
            "jpg" | "jpeg" => "jpg",
            "gif" => "gif",
            "webp" => "webp",
            "bmp" => "bmp",
            "avif" => "avif",
            _ => return Err("unsupported image type".into()),
        };
        if data.is_empty() {
            return Err("empty image".into());
        }
        let path = self.assets_dir().join(format!("{}.{ext}", content_hash(data)));
        if !path.exists() {
            write_atomic(&path, data).map_err(|e| e.to_string())?;
        }
        Ok(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("notter-test-{name}-{}", new_id()));
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn ids_are_unique() {
        let ids: HashSet<String> = (0..1000).map(|_| new_id()).collect();
        assert_eq!(ids.len(), 1000);
        assert!(ids.iter().all(|i| safe_id(i)));
    }

    #[test]
    fn title_is_first_nonempty_line() {
        assert_eq!(derive_title("\n  \n Hello world \nsecond"), "Hello world");
        assert_eq!(derive_title(""), "");
        assert_eq!(derive_title(&"x".repeat(200)).chars().count(), 60);
    }

    #[test]
    fn save_and_reload_roundtrip() {
        let root = tmp("roundtrip");
        let s = Store::load(root.clone());
        s.insert(Note { id: "abc1".into(), color: "#123456".into(), ..Default::default() });
        s.set_content("abc1", serde_json::json!({"type":"doc"}), "Hi there\nline2".into());
        s.update("abc1", |n| {
            n.x = Some(10);
            n.pinned = true;
        });
        s.flush();
        let s2 = Store::load(root.clone());
        let n = s2.get("abc1").expect("note persisted");
        assert_eq!(n.title, "Hi there");
        assert_eq!(n.color, "#123456");
        assert_eq!(n.x, Some(10));
        assert!(n.pinned);
        assert_eq!(n.doc["type"], "doc");
        fs::remove_dir_all(root).ok();
    }

    #[test]
    fn trash_filter_and_remove() {
        let root = tmp("trash");
        let s = Store::load(root.clone());
        s.insert(Note { id: "a".into(), ..Default::default() });
        s.insert(Note { id: "b".into(), ..Default::default() });
        s.flush();
        s.update("a", |n| n.trashed = true);
        assert_eq!(s.ids_where(|n| n.trashed), vec!["a".to_string()]);
        assert!(s.any_active());
        s.remove("a");
        s.flush();
        assert!(s.get("a").is_none());
        assert!(!root.join("notes").join("a.json").exists());
        fs::remove_dir_all(root).ok();
    }

    #[test]
    fn corrupt_note_is_skipped() {
        let root = tmp("corrupt");
        fs::create_dir_all(root.join("notes")).unwrap();
        fs::write(root.join("notes").join("bad.json"), b"{not json").unwrap();
        let s = Store::load(root.clone());
        assert!(s.metas().is_empty());
        fs::remove_dir_all(root).ok();
    }

    #[test]
    fn assets_are_deduplicated_and_validated() {
        let root = tmp("assets");
        let s = Store::load(root.clone());
        let a = s.save_asset(b"\x89PNGdata", "png").unwrap();
        let b = s.save_asset(b"\x89PNGdata", "PNG").unwrap();
        let c = s.save_asset(b"other", "png").unwrap();
        assert_eq!(a, b);
        assert_ne!(a, c);
        assert!(s.save_asset(b"x", "exe").is_err());
        assert!(s.save_asset(b"", "png").is_err());
        fs::remove_dir_all(root).ok();
    }

    #[test]
    fn settings_defaults_fill_missing_fields() {
        let s: Settings = serde_json::from_str(r#"{"theme":"dark"}"#).unwrap();
        assert_eq!(s.theme, "dark");
        assert_eq!(s.hotkeys.toggle_current, "Ctrl+Alt+H");
        assert_eq!(s.palette.len(), 8);
    }
}
