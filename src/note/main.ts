import { listen } from '@tauri-apps/api/event';
import type { Editor } from '@tiptap/core';
import { api } from '../shared/api';
import { debounce, h, icon, ICONS } from '../shared/dom';
import { applyNoteColor, applyTheme, onSystemThemeChange } from '../shared/themes';
import type { Note, Settings } from '../shared/types';
import '../styles/base.css';
import '../styles/note.css';
import { createBubble } from './bubble';
import { createEditor } from './editor';
import { toMarkdown } from './markdown';

const params = new URLSearchParams(location.search);
const id = params.get('id') ?? '';
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

let settings: Settings;
let color = '#FFF1A8';
let pinned = false;

async function boot() {
  settings = await api.getSettings();
  color = settings.defaultColor;
  applyTheme(settings);
  applyNoteColor(color, settings);

  // A pre-warmed window waits here (invisible) until Rust assigns it a new note.
  let activate!: () => void;
  const activated = new Promise<void>((r) => (activate = r));
  const stop = await listen('note-activate', () => activate());
  let note = await api.getNote(id);
  if (!note) {
    await activated;
    note = await api.getNote(id);
  }
  stop();
  if (note) start(note);
}

function start(note: Note) {
  color = note.color;
  pinned = note.pinned;
  applyNoteColor(color, settings);

  // ---- toolbar icons
  $('#b-new').append(icon(ICONS.plus));
  $('#b-pin').append(icon(ICONS.pin));
  $('#b-color').append(icon(ICONS.palette));
  $('#b-menu').append(icon(ICONS.more));
  $('#b-hide').append(icon(ICONS.close));
  $('#b-pin').classList.toggle('on', pinned);

  // ---- editor + autosave
  let dirty = false;
  const flush = async () => {
    if (!dirty) return;
    dirty = false;
    await api.saveContent(id, editor.getJSON(), editor.getText({ blockSeparator: '\n' }));
  };
  const scheduleSave = debounce(() => void flush(), 250);
  const bubbleEl = $('#bubble');
  let bubble: ReturnType<typeof createBubble>;
  const editor: Editor = createEditor(
    $('#editor'),
    note.doc,
    {
      onChange: () => {
        dirty = true;
        scheduleSave();
      },
      onSelection: () => bubble?.update(),
      onBlur: () => {
        void flush();
        bubble?.hideIfBlurred();
      },
    },
  );
  bubble = createBubble(bubbleEl, editor);
  editor.on('focus', () => bubble.update());
  window.addEventListener('beforeunload', () => void flush());

  // click on the empty area below the text focuses the end of the note
  $('#editor').addEventListener('mousedown', (e) => {
    if (e.target === $('#editor')) {
      e.preventDefault();
      editor.commands.focus('end');
    }
  });

  // ---- popovers
  const pop = $('#pop');
  const closePop = () => {
    pop.hidden = true;
    pop.replaceChildren();
  };
  const openPop = (anchor: HTMLElement, content: Node[]) => {
    const wasFor = pop.dataset.for;
    closePop();
    if (wasFor === anchor.id) {
      pop.dataset.for = '';
      return;
    }
    pop.dataset.for = anchor.id;
    pop.append(...content);
    pop.hidden = false;
    const r = anchor.getBoundingClientRect();
    pop.style.top = `${r.bottom + 4}px`;
    pop.style.left = `${Math.max(6, Math.min(window.innerWidth - pop.offsetWidth - 6, r.right - pop.offsetWidth))}px`;
  };
  document.addEventListener('mousedown', (e) => {
    if (!pop.hidden && !pop.contains(e.target as Node) && !(e.target as HTMLElement).closest('#bar button')) {
      closePop();
      pop.dataset.for = '';
    }
  });

  const setColor = (hex: string) => {
    color = hex;
    applyNoteColor(color, settings);
    void api.setColor(id, hex);
  };

  $('#b-color').addEventListener('click', (e) => {
    const sw = settings.palette.map((c) =>
      h('button', {
        class: 'sw' + (c.toLowerCase() === color.toLowerCase() ? ' on' : ''),
        style: { background: c },
        title: c,
        onclick: () => {
          setColor(c);
          closePop();
          pop.dataset.for = '';
        },
      }),
    );
    const custom = h('input', { type: 'color', class: 'sw-custom', value: color, title: 'Custom color' });
    custom.addEventListener('input', () => setColor(custom.value));
    openPop(e.currentTarget as HTMLElement, [h('div', { class: 'swatches' }, ...sw, custom)]);
  });

  const menuItem = (ic: string, label: string, fn: () => void) =>
    h('button', { class: 'mi', onclick: () => { closePop(); pop.dataset.for = ''; fn(); } }, icon(ic), h('span', {}, label));

  $('#b-menu').addEventListener('click', (e) => {
    openPop(e.currentTarget as HTMLElement, [
      h(
        'div',
        { class: 'menu' },
        menuItem(ICONS.copy, 'Copy as Markdown', () => void navigator.clipboard.writeText(toMarkdown(editor.getJSON()))),
        menuItem(ICONS.copy, 'Copy as plain text', () => void navigator.clipboard.writeText(editor.getText({ blockSeparator: '\n' }))),
        menuItem(ICONS.list2, 'All notes…', () => void api.openManager()),
        menuItem(ICONS.settings, 'Settings…', () => void api.openManager('settings')),
        h('div', { class: 'msep' }),
        menuItem(ICONS.trash, 'Delete note', () => void flush().then(() => api.trashNote(id))),
      ),
    ]);
  });

  $('#b-new').addEventListener('click', () => void api.createNote());
  $('#b-pin').addEventListener('click', () => {
    pinned = !pinned;
    $('#b-pin').classList.toggle('on', pinned);
    void api.setPinned(id, pinned);
  });
  const hide = () => void flush().then(() => api.hideNote(id));
  $('#b-hide').addEventListener('click', hide);

  // ---- keyboard
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      void api.createNote();
    } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'w') {
      e.preventDefault();
      hide();
    } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      bubble.openLink();
    } else if (e.key === 'Escape' && !pop.hidden) {
      closePop();
      pop.dataset.for = '';
    }
  });
  window.addEventListener('focus', () => {
    if (pop.hidden) editor.commands.focus();
  });

  // ---- live updates from Rust (manager changes color, settings change theme, ...)
  const reapply = () => {
    applyTheme(settings);
    applyNoteColor(color, settings);
  };
  void listen<Settings>('settings-changed', (e) => {
    settings = e.payload;
    reapply();
  });
  void listen('notes-changed', async () => {
    const m = await api.getMeta(id);
    if (!m || m.trashed) return;
    if (m.color !== color) {
      color = m.color;
      reapply();
    }
    if (m.pinned !== pinned) {
      pinned = m.pinned;
      $('#b-pin').classList.toggle('on', pinned);
    }
  });
  onSystemThemeChange(reapply);

  // Reveal the (hidden) window only after the first paint so there is never a white flash.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      void api.noteReady(id);
      if (!note.text) editor.commands.focus('end');
    }),
  );
}

void boot();

// Ctrl held → links look clickable
const modClass = (e: KeyboardEvent) => document.body.classList.toggle('mod', e.ctrlKey || e.metaKey);
window.addEventListener('keydown', modClass);
window.addEventListener('keyup', modClass);
window.addEventListener('blur', () => document.body.classList.remove('mod'));
