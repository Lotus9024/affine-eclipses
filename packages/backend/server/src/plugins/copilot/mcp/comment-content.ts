// EclipSes: the content the app stores in a comment or reply — a blocksuite
// DocSnapshot (page → note → paragraphs) — built from simple markdown, and its
// plain text back. Kept free of server imports so it can be tested alone.
import { randomBytes } from 'node:crypto';

function nanoid(size = 10) {
  const alphabet =
    'useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict';
  const bytes = randomBytes(size);
  let id = '';
  for (let i = 0; i < size; i++) id += alphabet[bytes[i] & 63];
  return id;
}

export type Delta = { insert: string; attributes?: Record<string, unknown> };
type BlockSnapshot = {
  type: 'block';
  id: string;
  flavour: string;
  version: number;
  props: Record<string, unknown>;
  children: BlockSnapshot[];
};

const internalText = (delta: Delta[]) => ({
  '$blocksuite:internal:text$': true,
  delta,
});

/** Inline markdown: **bold**, *italic*, `code`, ~~strike~~, [text](url). */
export function inlineDelta(source: string): Delta[] {
  const pattern =
    /(\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_)/g;
  const out: Delta[] = [];
  const push = (insert: string, attributes?: Record<string, unknown>) => {
    if (!insert) return;
    out.push(attributes ? { insert, attributes } : { insert });
  };
  let last = 0;
  for (const match of source.matchAll(pattern)) {
    const index = match.index ?? 0;
    push(source.slice(last, index));
    if (match[2] ?? match[3]) push(match[2] ?? match[3], { bold: true });
    else if (match[4]) push(match[4], { strike: true });
    else if (match[5]) push(match[5], { code: true });
    else if (match[6]) push(match[6], { link: match[7] });
    else push(match[8] ?? match[9], { italic: true });
    last = index + match[0].length;
  }
  push(source.slice(last));
  return out;
}

function contentBlock(line: string): BlockSnapshot {
  const block = (
    flavour: string,
    props: Record<string, unknown>
  ): BlockSnapshot => ({
    type: 'block',
    id: nanoid(),
    flavour,
    version: 1,
    props,
    children: [],
  });
  const heading = /^(#{1,6})\s+(.*)$/.exec(line);
  if (heading) {
    return block('affine:paragraph', {
      text: internalText(inlineDelta(heading[2])),
      type: `h${heading[1].length}`,
      collapsed: false,
    });
  }
  const quote = /^>\s?(.*)$/.exec(line);
  if (quote) {
    return block('affine:paragraph', {
      text: internalText(inlineDelta(quote[1])),
      type: 'quote',
      collapsed: false,
    });
  }
  const todo = /^[-*+]\s+\[( |x|X)\]\s+(.*)$/.exec(line);
  const bullet = /^[-*+]\s+(.*)$/.exec(line);
  const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
  const list = todo
    ? { type: 'todo', body: todo[2], checked: todo[1] !== ' ' }
    : bullet
      ? { type: 'bulleted', body: bullet[1], checked: false }
      : numbered
        ? { type: 'numbered', body: numbered[1], checked: false }
        : null;
  if (list) {
    return block('affine:list', {
      type: list.type,
      text: internalText(inlineDelta(list.body)),
      checked: list.checked,
      collapsed: false,
      order: null,
    });
  }
  return block('affine:paragraph', {
    text: internalText(inlineDelta(line)),
    type: 'text',
    collapsed: false,
  });
}

/**
 * The blocksuite DocSnapshot the app stores in a comment: page → note →
 * paragraphs (the same shape and props as the comment editor produces).
 */
export function commentSnapshot(markdown: string, now = Date.now()) {
  const lines = markdown
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.trimEnd())
    .filter(line => line.trim());
  const children = lines.length ? lines.map(contentBlock) : [contentBlock('')];
  return {
    type: 'page',
    meta: { id: nanoid(), title: '', createDate: now, tags: [] as string[] },
    blocks: {
      type: 'block',
      id: nanoid(),
      flavour: 'affine:page',
      version: 2,
      props: { title: internalText([]) },
      children: [
        {
          type: 'block',
          id: nanoid(),
          flavour: 'affine:note',
          version: 1,
          props: {
            xywh: '[0,0,498,92]',
            background: { dark: '#252525', light: '#ffffff' },
            index: 'a0',
            lockedBySelf: false,
            hidden: false,
            displayMode: 'both',
            edgeless: {
              style: {
                borderRadius: 8,
                borderSize: 4,
                borderStyle: 'none',
                shadowType: '--affine-note-shadow-box',
              },
            },
          },
          children,
        },
      ],
    },
  };
}

/** Plain text of a stored comment (each block on its own line). */
export function commentText(content: unknown): string {
  const value = content as {
    snapshot?: { blocks?: BlockSnapshot };
    preview?: unknown;
  } | null;
  const lines: string[] = [];
  const walk = (block?: BlockSnapshot) => {
    if (!block) return;
    const props = block.props ?? {};
    const raw = props.text as { delta?: Delta[] } | undefined;
    if (raw && Array.isArray(raw.delta) && block.flavour !== 'affine:page') {
      const body = raw.delta
        .map(op => {
          const mention = op.attributes?.mention as
            | { member?: string }
            | undefined;
          if (mention?.member) return `@${mention.member}`;
          const link = op.attributes?.link;
          return typeof link === 'string' && link !== op.insert
            ? `[${op.insert}](${link})`
            : String(op.insert ?? '');
        })
        .join('');
      const prefix =
        block.flavour === 'affine:list'
          ? props.type === 'numbered'
            ? '1. '
            : props.type === 'todo'
              ? props.checked
                ? '- [x] '
                : '- [ ] '
              : '- '
          : props.type === 'quote'
            ? '> '
            : /^h[1-6]$/.test(String(props.type))
              ? '#'.repeat(Number(String(props.type).slice(1))) + ' '
              : '';
      lines.push(prefix + body);
    }
    for (const child of block.children ?? []) walk(child);
  };
  walk(value?.snapshot?.blocks);
  return lines.join('\n').trim();
}

export function attachmentsOf(content: unknown) {
  const list = (content as { attachments?: unknown } | null)?.attachments;
  return Array.isArray(list) ? list : [];
}
