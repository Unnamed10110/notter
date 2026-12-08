use crate::store::Store;
use std::sync::Mutex;

/// Volatile UI bookkeeping (not persisted).
#[derive(Default)]
pub struct Ui {
    /// Note whose window was focused most recently ("the current note").
    pub last_focused: Option<String>,
    /// True after "hide all"; the next toggle-all shows everything again.
    pub all_hidden: bool,
    /// Id of the pre-warmed hidden window waiting to become the next new note.
    pub spare: Option<String>,
    /// Note that should grab focus as soon as its page reports ready.
    pub focus_on_ready: Option<String>,
}

pub struct AppState {
    pub store: Store,
    pub ui: Mutex<Ui>,
}
