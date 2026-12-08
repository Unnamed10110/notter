import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import type { EditorView } from '@tiptap/pm/view';
import { api } from '../shared/api';

function imageFiles(list: FileList | DataTransferItemList | null | undefined): File[] {
  const out: File[] = [];
  if (!list) return out;
  for (let i = 0; i < list.length; i++) {
    const it = list[i] as File | DataTransferItem;
    const f = it instanceof File ? it : it.kind === 'file' ? it.getAsFile() : null;
    if (f && /^image\/(png|jpe?g|gif|webp|bmp|avif)$/.test(f.type)) out.push(f);
  }
  return out;
}

async function insertImages(editor: Editor, files: File[], pos?: number) {
  for (const f of files) {
    try {
      const src = await api.saveImage(f);
      const chain = editor.chain().focus();
      // trailing paragraph keeps the caret below the image instead of selecting it
      (pos === undefined ? chain : chain.setTextSelection(pos))
        .insertContent([{ type: 'image', attrs: { src } }, { type: 'paragraph' }])
        .run();
    } catch (e) {
      console.error('image insert failed', e);
    }
  }
}

export function createEditor(
  element: HTMLElement,
  content: unknown,
  handlers: { onChange: () => void; onSelection: () => void; onBlur: () => void },
): Editor {
  const hasContent = content && typeof content === 'object' && Object.keys(content as object).length > 0;
  const editor = new Editor({
    element,
    content: hasContent ? (content as object) : '',
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: 'https' },
        heading: { levels: [1, 2, 3] },
      }),
      Highlight,
      TextStyle,
      Color,
      TaskList,
      TaskItem.configure({ nested: true }),
      Image.configure({
        allowBase64: false,
        resize: { enabled: true, directions: ['bottom-right', 'bottom-left'], minWidth: 40, minHeight: 40, alwaysPreserveAspectRatio: true },
      }),
      Placeholder.configure({ placeholder: 'Take a note…' }),
    ],
    editorProps: {
      attributes: { spellcheck: 'true', autocapitalize: 'sentences' },
      handlePaste(_view: EditorView, event: ClipboardEvent) {
        const files = imageFiles(event.clipboardData?.files);
        if (!files.length) return false;
        void insertImages(editor, files);
        return true;
      },
      handleDrop(view: EditorView, event: DragEvent, _slice, moved: boolean) {
        if (moved) return false;
        const files = imageFiles(event.dataTransfer?.files);
        if (!files.length) return false;
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        void insertImages(editor, files, at?.pos);
        return true;
      },
      handleClick(_view: EditorView, _pos: number, event: MouseEvent) {
        const a = (event.target as HTMLElement).closest('a');
        if (a && (event.ctrlKey || event.metaKey)) {
          const href = a.getAttribute('href');
          if (href) void api.openUrl(href);
          return true;
        }
        return false;
      },
    },
    onUpdate: handlers.onChange,
    onSelectionUpdate: handlers.onSelection,
    onBlur: handlers.onBlur,
  });
  return editor;
}
