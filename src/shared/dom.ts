type Child = Node | string | null | undefined | false;

/** Tiny hyperscript helper; text is always inserted as text nodes (no HTML injection). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v as Record<string, string>)) {
        if (sk.startsWith('--')) el.style.setProperty(sk, sv);
        else (el.style as unknown as Record<string, string>)[sk] = sv;
      }
    }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k in el && k !== 'list') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number) {
  let t: number | undefined;
  const wrapped = (...a: A) => {
    clearTimeout(t);
    t = window.setTimeout(() => fn(...a), ms);
  };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

const NS = 'http://www.w3.org/2000/svg';
/** Build a 16px stroke icon from path data. */
export function icon(paths: string, fill = false): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', fill ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of paths.split('|')) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

export const ICONS = {
  plus: 'M8 3v10|M3 8h10',
  pin: 'M9.5 2.5l4 4-2 .8-2.2 2.2.4 3-1 1-2.8-2.8-4 4|M7 4.5l4.5 4.5',
  palette: 'M8 2a6 6 0 1 0 0 12c1 0 1.5-.7 1.2-1.5-.3-.9.2-1.7 1.1-1.7H12a2 2 0 0 0 2-2A6 6 0 0 0 8 2z',
  more: 'M3.5 8h.01|M8 8h.01|M12.5 8h.01',
  close: 'M4 4l8 8|M12 4l-8 8',
  bold: 'M5 3h3.5a2.5 2.5 0 0 1 0 5H5z|M5 8h4a2.5 2.5 0 0 1 0 5H5z',
  italic: 'M10 3H7|M9 13H6|M9.5 3l-3 10',
  underline: 'M5 3v5a3 3 0 0 0 6 0V3|M4 13.5h8',
  strike: 'M3 8h10|M10.5 5.2C10.2 4 9.3 3.3 8 3.3c-1.6 0-2.6.8-2.6 2 0 2.4 5.2 1.3 5.2 3.9 0 1.2-1.1 2-2.7 2-1.4 0-2.4-.7-2.7-2',
  highlight: 'M3 13.5h10|M9.5 2.5l4 4-5 5H5.5v-3z',
  link: 'M6.8 9.2a2.5 2.5 0 0 0 3.5 0l2.2-2.2a2.5 2.5 0 0 0-3.5-3.5l-.7.7|M9.2 6.8a2.5 2.5 0 0 0-3.5 0L3.5 9a2.5 2.5 0 0 0 3.5 3.5l.7-.7',
  list: 'M6 4h7|M6 8h7|M6 12h7|M3 4h.01|M3 8h.01|M3 12h.01',
  check: 'M3 4l1.2 1.2L6 3.5|M3 9l1.2 1.2L6 8.5|M8 4.5h5|M8 9.5h5|M3 13.5h.01',
  heading: 'M3.5 3v10|M12.5 3v10|M3.5 8h9',
  clear: 'M4 4l8 8|M3 13l5-10',
  textcolor: 'M4.5 11.5L8 3l3.5 8.5|M5.7 9h4.6|M3 14h10',
  trash: 'M3 4.5h10|M6 4.5V3h4v1.5|M4.5 4.5l.6 8.5h5.8l.6-8.5',
  copy: 'M5.5 5.5h7v7h-7z|M3.5 10.5v-7h7',
  list2: 'M3 4h10|M3 8h10|M3 12h6',
  eye: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z|M8 9.8a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6z',
  eyeoff: 'M2 2l12 12|M6.3 4A6 6 0 0 1 8 3.5C12 3.5 14.5 8 14.5 8a10 10 0 0 1-2 2.5|M4 5.6C2.5 6.8 1.5 8 1.5 8S4 12.5 8 12.5c.8 0 1.5-.2 2.1-.4',
  restore: 'M3 8a5 5 0 1 0 1.5-3.5|M3 2.5v3h3',
  search: 'M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10z|M14 14l-3.5-3.5',
  settings: 'M2.5 5h11|M2.5 11h11|M6 3v4|M10 9v4',
};
