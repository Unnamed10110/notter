import { listen } from '@tauri-apps/api/event';
import { api } from '../shared/api';
import { debounce, h, icon, ICONS } from '../shared/dom';
import { applyTheme, isDark, noteColors, onSystemThemeChange } from '../shared/themes';
import type { NoteMeta, Settings } from '../shared/types';
import '../styles/base.css';
import '../styles/manager.css';

type Tab = 'notes' | 'trash' | 'settings';

let tab: Tab = location.hash === '#settings' ? 'settings' : 'notes';
let settings: Settings;
let notes: NoteMeta[] = [];
let query = '';
let lastSent = '';
let errors: string[] = [];

const root = document.getElementById('root')!;

function ago(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(ms).toLocaleDateString();
}

// ------------------------------------------------------------------ shell
function render() {
  const live = notes.filter((n) => !n.trashed);
  const trash = notes.filter((n) => n.trashed);
  const navBtn = (t: Tab, ic: string, label: string, count?: number) =>
    h('button', { class: tab === t ? 'on' : '', onclick: () => { tab = t; render(); } }, icon(ic), h('span', {}, label), count ? h('span', { class: 'count' }, String(count)) : null);

  const nav = h(
    'nav',
    {},
    h('div', { class: 'brand' }, h('i'), 'Notter'),
    navBtn('notes', ICONS.list2, 'Notes', live.length),
    navBtn('trash', ICONS.trash, 'Trash', trash.length),
    h('div', { class: 'grow' }),
    navBtn('settings', ICONS.settings, 'Settings'),
  );
  const main = h('main', {});
  if (tab === 'settings') main.append(...settingsView());
  else main.append(...listView(tab === 'trash'));
  root.replaceChildren(nav, main);
}

// ------------------------------------------------------------------ notes list
function listView(trash: boolean): HTMLElement[] {
  const q = query.trim().toLowerCase();
  const items = notes
    .filter((n) => n.trashed === trash)
    .filter((n) => !q || n.title.toLowerCase().includes(q) || n.text.toLowerCase().includes(q))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated);

  const search = h('input', { type: 'text', placeholder: trash ? 'Search trash' : 'Search notes', value: query });
  search.addEventListener('input', () => {
    query = search.value;
    const pos = search.selectionStart;
    render();
    const again = root.querySelector<HTMLInputElement>('.search input')!;
    again.focus();
    again.setSelectionRange(pos, pos);
  });

  const head = h(
    'div',
    { class: 'head' },
    h('h1', {}, trash ? 'Trash' : 'Notes'),
    h('div', { class: 'search' }, icon(ICONS.search), search),
    trash
      ? h('button', { class: 'btn danger', onclick: async () => { if (items.length) await api.emptyTrash(); } }, 'Empty trash')
      : h('button', { class: 'btn primary', onclick: () => void api.createNote() }, icon(ICONS.plus), 'New note'),
  );

  const dark = isDark(settings);
  const grid = h('div', { class: 'grid' });
  for (const n of items) {
    const c = noteColors(n.color, dark);
    const snippet = n.text.split('\n').slice(1).join('\n').trim() || '';
    const act = (ic: string, title: string, fn: () => void) =>
      h('button', { title, onclick: (e: Event) => { e.stopPropagation(); fn(); } }, icon(ic));
    const acts = trash
      ? [act(ICONS.restore, 'Restore', () => void api.restoreNote(n.id)), act(ICONS.close, 'Delete forever', () => void api.deleteForever(n.id))]
      : [
          act(n.visible ? ICONS.eyeoff : ICONS.eye, n.visible ? 'Hide' : 'Show', () => void (n.visible ? api.hideNote(n.id) : api.showNote(n.id))),
          act(ICONS.trash, 'Move to trash', () => void api.trashNote(n.id)),
        ];
    grid.append(
      h(
        'div',
        {
          class: 'card',
          style: { '--cbg': c.bg, '--cfg': c.fg, '--cb': c.border },
          onclick: () => void (trash ? api.restoreNote(n.id) : api.showNote(n.id)),
        },
        h('div', { class: 't' + (n.title ? '' : ' empty') }, n.title || 'Empty note'),
        h('div', { class: 's' }, snippet),
        h('div', { class: 'm' }, n.visible && !trash ? h('i', { class: 'dot', title: 'Open on desktop' }) : null, n.pinned ? 'Pinned · ' : '', ago(n.updated)),
        h('div', { class: 'acts' }, ...acts),
      ),
    );
  }
  const body = items.length
    ? grid
    : h('div', { class: 'empty-state' }, q ? 'No notes match your search.' : trash ? 'Trash is empty.' : 'No notes yet — press the button above or Ctrl+Alt+N.');
  return [head, h('div', { class: 'scroll' }, body)];
}

// ------------------------------------------------------------------ settings
const save = debounce(async () => {
  lastSent = JSON.stringify(settings);
  errors = await api.setSettings(settings);
  const el = document.getElementById('errs');
  if (el) el.textContent = errors.join('\n');
}, 250);

function change(mut: (s: Settings) => void, rerender = true) {
  mut(settings);
  applyTheme(settings);
  save();
  if (rerender) render();
}

const KEYNAMES: Record<string, string> = {
  Space: 'Space', Enter: 'Enter', Tab: 'Tab', Escape: 'Escape', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Minus: '-', Equal: '=', Comma: ',', Period: '.',
  Slash: '/', Semicolon: ';', Quote: "'", Backquote: '`', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
};

function comboFromEvent(e: KeyboardEvent): string | null {
  if (['ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight'].includes(e.code)) return null;
  let key: string | undefined = KEYNAMES[e.code];
  if (!key) {
    if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
    else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
    else if (/^F\d{1,2}$/.test(e.code)) key = e.code;
  }
  if (!key) return null;
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean) as string[];
  if (!mods.length && !/^F\d/.test(key)) return null; // global hotkeys need a modifier
  return [...mods, key].join('+');
}

function hotkeyInput(get: () => string, set: (v: string) => void): HTMLElement {
  const el = h('input', { class: 'hk', readOnly: true, value: get() || 'Not set', title: 'Click, then press a shortcut. Backspace clears.' });
  el.addEventListener('focus', () => { el.classList.add('rec'); el.value = 'Press keys…'; });
  el.addEventListener('blur', () => { el.classList.remove('rec'); el.value = get() || 'Not set'; });
  el.addEventListener('keydown', (e) => {
    e.preventDefault();
    if (e.key === 'Backspace' || e.key === 'Delete') {
      set('');
      el.blur();
      return;
    }
    const combo = comboFromEvent(e);
    if (combo) {
      set(combo);
      el.blur();
    }
  });
  return el;
}

function settingsView(): HTMLElement[] {
  const s = settings;
  const row = (label: string, hint: string | null, control: Node) =>
    h('div', { class: 'row' }, h('div', { class: 'lbl' }, label, hint ? h('small', {}, hint) : null), control);
  const toggle = (checked: boolean, on: (v: boolean) => void) => {
    const i = h('input', { type: 'checkbox', checked });
    i.addEventListener('change', () => on(i.checked));
    return h('label', { class: 'switch' }, i, h('span'));
  };
  const seg = (opts: [string, string][], cur: string, on: (v: string) => void) =>
    h('div', { class: 'seg' }, ...opts.map(([v, l]) => h('button', { class: v === cur ? 'on' : '', onclick: () => on(v) }, l)));

  const fonts: [string, string][] = [['system', 'System (Segoe UI)'], ['serif', 'Serif (Georgia)'], ['mono', 'Monospace'], ['handwriting', 'Handwriting']];
  const fontSel = h('select', {}, ...fonts.map(([v, l]) => h('option', { value: v, selected: v === s.fontFamily }, l)));
  fontSel.addEventListener('change', () => change((x) => (x.fontFamily = fontSel.value), false));
  const sizeLabel = h('span', { style: { width: '34px', textAlign: 'right' } }, `${s.fontSize}px`);
  const size = h('input', { type: 'range', min: 12, max: 24, step: 1, value: s.fontSize });
  size.addEventListener('input', () => {
    sizeLabel.textContent = `${size.value}px`;
    change((x) => (x.fontSize = Number(size.value)), false);
  });

  const palette = h('div', { class: 'pal' });
  s.palette.forEach((c, i) => {
    palette.append(
      h(
        'div',
        {
          class: 'chip' + (c.toLowerCase() === s.defaultColor.toLowerCase() ? ' def' : ''),
          style: { background: c },
          title: `${c}\nClick to use as default for new notes`,
          onclick: () => change((x) => (x.defaultColor = c)),
        },
        s.palette.length > 1
          ? h('span', { class: 'x', title: 'Remove', onclick: (e: Event) => { e.stopPropagation(); change((x) => { x.palette.splice(i, 1); if (x.defaultColor === c) x.defaultColor = x.palette[0]; }); } }, '×')
          : null,
      ),
    );
  });
  const addInput = h('input', { type: 'color', value: '#ffd166', title: 'Add color' });
  addInput.addEventListener('change', () => change((x) => { if (!x.palette.includes(addInput.value)) x.palette.push(addInput.value); }));
  palette.append(h('div', { class: 'chip add' }, '+', addInput));

  const hk = (label: string, key: keyof Settings['hotkeys'], hint?: string) =>
    row(label, hint ?? null, hotkeyInput(() => s.hotkeys[key], (v) => change((x) => (x.hotkeys[key] = v))));

  return [
    h('div', { class: 'head' }, h('h1', {}, 'Settings')),
    h(
      'div',
      { class: 'scroll' },
      h('div', { class: 'sec' }, h('h2', {}, 'Appearance'), h('div', { class: 'panel' },
        row('Theme', 'Notes adapt their colors for dark mode', seg([['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], s.theme, (v) => change((x) => (x.theme = v as Settings['theme'])))),
        row('Font', null, h('div', { class: 'field' }, fontSel)),
        row('Text size', null, h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center' } }, size, sizeLabel)),
      )),
      h('div', { class: 'sec' }, h('h2', {}, 'Note colors'), h('div', { class: 'panel' }, palette,
        h('div', { class: 'note' }, 'Click a color to make it the default for new notes (ringed). Hover to remove, or add your own. Any note can also use a fully custom color from its palette button.'),
      )),
      h('div', { class: 'sec' }, h('h2', {}, 'Global shortcuts'), h('div', { class: 'panel' },
        hk('Hide / show current note', 'toggleCurrent', 'The note you used last'),
        hk('Hide / show all notes', 'toggleAll', 'Also available by clicking the tray icon'),
        hk('New note', 'newNote'),
        hk('Open this window', 'manager'),
      ), h('div', { class: 'err', id: 'errs' }, errors.join('\n'))),
      h('div', { class: 'sec' }, h('h2', {}, 'General'), h('div', { class: 'panel' },
        row('Start with Windows', 'Launch quietly into the tray at sign-in', toggle(s.autostart, (v) => change((x) => (x.autostart = v), false))),
        row('Instant new notes', 'Keeps one hidden window ready (uses a little extra memory)', toggle(s.prewarm, (v) => change((x) => (x.prewarm = v), false))),
      )),
    ),
  ];
}

// ------------------------------------------------------------------ boot
async function refresh() {
  notes = await api.listNotes();
  if (tab !== 'settings') render();
}

async function boot() {
  settings = await api.getSettings();
  applyTheme(settings);
  notes = await api.listNotes();
  render();
  requestAnimationFrame(() => requestAnimationFrame(() => void api.managerReady()));

  const refreshSoon = debounce(() => void refresh(), 80);
  void listen('notes-changed', refreshSoon);
  void listen<string>('manager-goto', (e) => {
    tab = e.payload === 'settings' ? 'settings' : 'notes';
    render();
  });
  void listen<Settings>('settings-changed', (e) => {
    if (JSON.stringify(e.payload) === lastSent) return;
    settings = e.payload;
    applyTheme(settings);
    render();
  });
  onSystemThemeChange(() => { applyTheme(settings); render(); });
  window.setInterval(() => { if (tab !== 'settings') render(); }, 60000); // refresh "x min ago"
}

void boot();
