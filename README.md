# Notter

Fast, lightweight sticky notes for Windows. Tauri v2 (Rust + WebView2) with a vanilla-TypeScript / Tiptap front end.
The release exe is ~4 MB and lives in the system tray.

## Features
- Every note is its own small frameless window; no taskbar clutter, everything lives in the tray icon.
- Global hotkeys (configurable in Settings):
  - `Ctrl+Alt+H` hide / show the **current** note (the one you used last)
  - `Ctrl+Alt+Shift+H` hide / show **all** notes (also: left-click the tray icon)
  - `Ctrl+Alt+N` new note, `Ctrl+Alt+M` open the notes manager
- Rich text: bold, italic, underline, strike, highlight, text color, headings, bullet lists, checklists, code, quotes,
  Markdown shortcuts (`# `, `- `, `[] `, `**bold**`), links (auto-linked, Ctrl+click to open), images (paste or drag & drop, resizable).
- Per-note color (palette + any custom color), pin on top, light / dark / system theme, font and size.
- Notes manager: search, trash with restore, settings. "Copy as Markdown" per note.
- Instant notes: one hidden window is pre-warmed so a new note appears immediately (can be turned off).
- Data lives in `%APPDATA%\Notter` (`notes\*.json`, `assets\`, `settings.json`); writes are atomic.

## Build
```powershell
.\build.ps1              # -> dist\Notter.exe (standalone)
.\build.ps1 -Installer   # also builds the NSIS installer into dist\
.\build.ps1 -Clean       # clean first
```
Requires Node 20+, Rust (msvc toolchain) and the VS C++ Build Tools. WebView2 ships with Windows 11.

## Develop
```powershell
npm install
npm run tauri dev
cd src-tauri; cargo test
```
