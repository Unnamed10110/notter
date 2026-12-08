export interface Note {
  id: string;
  title: string;
  doc: unknown;
  text: string;
  color: string;
  x?: number | null;
  y?: number | null;
  w: number;
  h: number;
  pinned: boolean;
  visible: boolean;
  trashed: boolean;
  created: number;
  updated: number;
}

export interface NoteMeta {
  id: string;
  title: string;
  text: string;
  color: string;
  pinned: boolean;
  visible: boolean;
  trashed: boolean;
  created: number;
  updated: number;
}

export interface Hotkeys {
  toggleCurrent: string;
  toggleAll: string;
  newNote: string;
  manager: string;
}

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  defaultColor: string;
  palette: string[];
  fontFamily: string;
  fontSize: number;
  prewarm: boolean;
  autostart: boolean;
  hotkeys: Hotkeys;
}
