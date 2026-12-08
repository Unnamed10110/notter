import type { Settings } from './types';

type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [255, 241, 168];
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function rgbToHex([r, g, b]: RGB): string {
  return '#' + [r, g, b].map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('');
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function luminance([r, g, b]: RGB): number {
  const f = (c: number) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function isDark(settings: Pick<Settings, 'theme'>): boolean {
  if (settings.theme === 'dark') return true;
  if (settings.theme === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Derive all colors a note needs from its base color, so any custom color stays readable. */
export function noteColors(hex: string, dark: boolean) {
  const base = hexToRgb(hex);
  const bg = dark ? mix(base, [30, 30, 32], 0.76) : base;
  const light = luminance(bg) > 0.42;
  const fg: RGB = light ? [28, 28, 30] : [240, 240, 242];
  const edge: RGB = light ? [0, 0, 0] : [255, 255, 255];
  return {
    bg: rgbToHex(bg),
    bar: rgbToHex(mix(bg, edge, 0.06)),
    fg: rgbToHex(fg),
    muted: rgbToHex(mix(bg, fg, 0.55)),
    hover: `rgba(${edge.join(',')},0.1)`,
    border: `rgba(${edge.join(',')},0.14)`,
    accent: rgbToHex(light ? mix(base, [0, 60, 160], 0.78) : mix(bg, [140, 190, 255], 0.85)),
    scheme: light ? 'light' : 'dark',
  };
}

const FONTS: Record<string, string> = {
  system: `"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif`,
  serif: `"Georgia","Cambria",serif`,
  mono: `"Cascadia Code","Consolas",monospace`,
  handwriting: `"Segoe Print","Ink Free","Comic Sans MS",cursive`,
};

export function fontStack(name: string): string {
  return FONTS[name] ?? (name ? `${name},${FONTS.system}` : FONTS.system);
}

/** App-wide theme variables (fonts, light/dark chrome). */
export function applyTheme(settings: Settings) {
  const root = document.documentElement;
  const dark = isDark(settings);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.setProperty('--font', fontStack(settings.fontFamily));
  root.style.setProperty('--fsize', `${settings.fontSize}px`);
  root.style.colorScheme = dark ? 'dark' : 'light';
}

export function applyNoteColor(hex: string, settings: Settings) {
  const c = noteColors(hex, isDark(settings));
  const s = document.documentElement.style;
  s.setProperty('--bg', c.bg);
  s.setProperty('--bar', c.bar);
  s.setProperty('--fg', c.fg);
  s.setProperty('--muted', c.muted);
  s.setProperty('--hover', c.hover);
  s.setProperty('--border', c.border);
  s.setProperty('--accent', c.accent);
  s.colorScheme = c.scheme;
}

/** Re-run `fn` when the OS theme flips (only matters for theme = system). */
export function onSystemThemeChange(fn: () => void) {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', fn);
}
