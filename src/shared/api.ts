import { invoke, convertFileSrc } from '@tauri-apps/api/core';
import type { Note, NoteMeta, Settings } from './types';

export const api = {
  listNotes: () => invoke<NoteMeta[]>('list_notes'),
  getNote: (id: string) => invoke<Note | null>('get_note', { id }),
  getMeta: (id: string) => invoke<NoteMeta | null>('get_meta', { id }),
  saveContent: (id: string, doc: unknown, text: string) => invoke<boolean>('save_content', { id, doc, text }),
  setColor: (id: string, color: string) => invoke<void>('set_color', { id, color }),
  setPinned: (id: string, pinned: boolean) => invoke<void>('set_pinned', { id, pinned }),
  createNote: () => invoke<string>('create_note'),
  hideNote: (id: string) => invoke<void>('hide_note', { id }),
  showNote: (id: string) => invoke<void>('show_note', { id }),
  trashNote: (id: string) => invoke<void>('trash_note', { id }),
  restoreNote: (id: string) => invoke<void>('restore_note', { id }),
  deleteForever: (id: string) => invoke<void>('delete_forever', { id }),
  emptyTrash: () => invoke<void>('empty_trash'),
  noteReady: (id: string) => invoke<void>('note_ready', { id }),
  managerReady: () => invoke<void>('manager_ready'),
  openManager: (tab?: string) => invoke<void>('open_manager', { tab }),
  getSettings: () => invoke<Settings>('get_settings'),
  setSettings: (settings: Settings) => invoke<string[]>('set_settings', { settings }),
  openUrl: (url: string) => invoke<void>('open_url', { url }),

  /** Store image bytes on disk and return a URL the webview can load. */
  async saveImage(file: Blob): Promise<string> {
    const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const path = await invoke<string>('save_asset', bytes, { headers: { 'x-ext': ext } });
    return convertFileSrc(path);
  },
};
