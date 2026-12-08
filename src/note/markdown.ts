/** Minimal ProseMirror-JSON → Markdown serializer for "Copy as Markdown". */
interface PMNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: PMNode[];
}

function inline(nodes: PMNode[] = []): string {
  return nodes
    .map((n) => {
      if (n.type === 'hardBreak') return '  \n';
      if (n.type === 'image') return `![${n.attrs?.alt ?? ''}](${n.attrs?.src ?? ''})`;
      let t = n.text ?? '';
      const marks = n.marks ?? [];
      const has = (m: string) => marks.some((x) => x.type === m);
      if (has('code')) t = '`' + t + '`';
      if (has('bold')) t = `**${t}**`;
      if (has('italic')) t = `*${t}*`;
      if (has('strike')) t = `~~${t}~~`;
      if (has('highlight')) t = `==${t}==`;
      const link = marks.find((x) => x.type === 'link');
      if (link) t = `[${t}](${link.attrs?.href ?? ''})`;
      return t;
    })
    .join('');
}

function block(n: PMNode, indent = ''): string {
  const kids = n.content ?? [];
  switch (n.type) {
    case 'paragraph':
      return indent + inline(kids);
    case 'heading':
      return '#'.repeat(Number(n.attrs?.level ?? 1)) + ' ' + inline(kids);
    case 'codeBlock':
      return '```\n' + kids.map((k) => k.text ?? '').join('') + '\n```';
    case 'blockquote':
      return kids.map((k) => block(k)).join('\n\n').split('\n').map((l) => '> ' + l).join('\n');
    case 'horizontalRule':
      return '---';
    case 'image':
      return inline([n]);
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return kids.map((li, i) => listItem(n.type, li, i, indent, Number(n.attrs?.start ?? 1))).join('\n');
    default:
      return kids.map((k) => block(k, indent)).join('\n\n');
  }
}

function listItem(kind: string, li: PMNode, i: number, indent: string, start: number): string {
  const marker =
    kind === 'orderedList' ? `${start + i}. ` : kind === 'taskList' ? (li.attrs?.checked ? '- [x] ' : '- [ ] ') : '- ';
  const [first, ...rest] = li.content ?? [];
  const pad = indent + '  ';
  const head = indent + marker + (first ? block(first).replace(/^\s+/, '') : '');
  const tail = rest.map((r) => (/List$/.test(r.type) ? block(r, pad) : pad + block(r)));
  return [head, ...tail].join('\n');
}

export function toMarkdown(doc: unknown): string {
  const root = doc as PMNode;
  return (root?.content ?? []).map((n) => block(n)).join('\n\n').trim() + '\n';
}
