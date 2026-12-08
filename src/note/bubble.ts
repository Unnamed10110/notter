import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { h, icon, ICONS } from '../shared/dom';

interface Item {
  el: HTMLButtonElement;
  active?: () => boolean;
}

/** Floating selection toolbar: formatting without a permanent ribbon. */
export function createBubble(host: HTMLElement, editor: Editor) {
  const items: Item[] = [];
  const keepFocus = (e: Event) => e.preventDefault();

  const add = (ic: string, title: string, run: () => void, active?: () => boolean): HTMLButtonElement => {
    const el = h('button', { class: 'bb', title, type: 'button', onmousedown: keepFocus, onclick: run }, icon(ic));
    items.push({ el, active });
    return el;
  };

  const colorInput = h('input', { type: 'color', class: 'hidden-color', tabIndex: -1 });
  colorInput.addEventListener('input', () => editor.chain().focus().setColor(colorInput.value).run());

  const main = h('div', { class: 'bgroup' });
  main.append(
    add(ICONS.bold, 'Bold (Ctrl+B)', () => editor.chain().focus().toggleBold().run(), () => editor.isActive('bold')),
    add(ICONS.italic, 'Italic (Ctrl+I)', () => editor.chain().focus().toggleItalic().run(), () => editor.isActive('italic')),
    add(ICONS.underline, 'Underline (Ctrl+U)', () => editor.chain().focus().toggleUnderline().run(), () => editor.isActive('underline')),
    add(ICONS.strike, 'Strikethrough', () => editor.chain().focus().toggleStrike().run(), () => editor.isActive('strike')),
    add(ICONS.highlight, 'Highlight', () => editor.chain().focus().toggleHighlight().run(), () => editor.isActive('highlight')),
    add(ICONS.textcolor, 'Text color', () => {
      colorInput.value = (editor.getAttributes('textStyle').color as string) || '#d32f2f';
      colorInput.click();
    }),
    h('span', { class: 'bsep' }),
    add(ICONS.heading, 'Heading', () => editor.chain().focus().toggleHeading({ level: 2 }).run(), () => editor.isActive('heading')),
    add(ICONS.list, 'Bulleted list', () => editor.chain().focus().toggleBulletList().run(), () => editor.isActive('bulletList')),
    add(ICONS.check, 'Checklist', () => editor.chain().focus().toggleTaskList().run(), () => editor.isActive('taskList')),
    h('span', { class: 'bsep' }),
    add(ICONS.link, 'Link (Ctrl+K)', () => openLink(), () => editor.isActive('link')),
    add(ICONS.clear, 'Clear formatting', () => editor.chain().focus().unsetAllMarks().clearNodes().run()),
    colorInput,
  );

  // link editing mode
  const input = h('input', { class: 'linkin', type: 'url', placeholder: 'Paste or type a link, press Enter', spellcheck: false });
  const linkRow = h('div', { class: 'bgroup', hidden: true }, input);
  host.append(main, linkRow);

  const closeLink = () => {
    linkRow.hidden = true;
    main.hidden = false;
    editor.commands.focus();
    refresh();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const v = input.value.trim();
      const chain = editor.chain().focus().extendMarkRange('link');
      if (v) chain.setLink({ href: /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}` }).run();
      else chain.unsetLink().run();
      closeLink();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeLink();
    }
  });

  function openLink() {
    if (editor.isActive('link') && editor.state.selection.empty === false && !input.value) {
      // fallthrough: edit existing
    }
    input.value = (editor.getAttributes('link').href as string) || '';
    main.hidden = true;
    linkRow.hidden = false;
    host.hidden = false;
    position();
    input.focus();
    input.select();
  }

  function refresh() {
    for (const it of items) if (it.active) it.el.classList.toggle('on', it.active());
  }

  function position() {
    const { from, to } = editor.state.selection;
    const a = editor.view.coordsAtPos(from);
    const b = editor.view.coordsAtPos(to);
    const w = host.offsetWidth;
    const hgt = host.offsetHeight;
    let left = (a.left + b.right) / 2 - w / 2;
    left = Math.max(6, Math.min(window.innerWidth - w - 6, left));
    let top = Math.min(a.top, b.top) - hgt - 8;
    if (top < 34) top = Math.max(b.bottom, a.bottom) + 8; // flip below when no room above
    host.style.left = `${left}px`;
    host.style.top = `${top}px`;
  }

  function update() {
    const sel = editor.state.selection;
    const visible = editor.isFocused && !sel.empty && !(sel instanceof NodeSelection) && linkRow.hidden;
    if (!visible && linkRow.hidden) {
      host.hidden = true;
      return;
    }
    if (!linkRow.hidden) return;
    host.hidden = false;
    refresh();
    position();
  }

  function hideIfBlurred() {
    setTimeout(() => {
      if (!host.contains(document.activeElement)) {
        linkRow.hidden = true;
        main.hidden = false;
        host.hidden = true;
      }
    }, 0);
  }

  return { update, hideIfBlurred, openLink, refresh };
}
