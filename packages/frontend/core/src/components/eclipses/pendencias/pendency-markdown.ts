// EclipSes: the description of a new pendência (simple markdown typed in the
// "Nova pendência" dialog) written as blocks of its ticket page: one block per
// line — paragraphs, "# " headings, "- " / "1. " lists, "- [ ] " to-dos,
// "> " quotes — with **bold**, *italic*, `code`, ~~strike~~ and [links](url).
import { type Store, Text } from '@blocksuite/affine/store';

type Delta = { insert: string; attributes?: Record<string, unknown> };

const INLINE =
  /(\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_)/;

/** inline markdown of one line as a rich-text delta */
export const inlineDelta = (line: string): Delta[] => {
  const out: Delta[] = [];
  let rest = line;
  while (rest) {
    const match = INLINE.exec(rest);
    if (!match) {
      out.push({ insert: rest });
      break;
    }
    if (match.index > 0) out.push({ insert: rest.slice(0, match.index) });
    const [whole, , bold1, bold2, strike, code, linkText, url, it1, it2] =
      match;
    if (bold1 || bold2) {
      out.push({ insert: bold1 ?? bold2, attributes: { bold: true } });
    } else if (strike) {
      out.push({ insert: strike, attributes: { strike: true } });
    } else if (code) {
      out.push({ insert: code, attributes: { code: true } });
    } else if (linkText && url) {
      out.push({ insert: linkText, attributes: { link: url } });
    } else {
      out.push({ insert: it1 ?? it2 ?? whole, attributes: { italic: true } });
    }
    rest = rest.slice(match.index + whole.length);
  }
  return out.filter(d => d.insert);
};

export type MarkdownBlock =
  | { flavour: 'affine:paragraph'; type: string; text: string }
  | {
      flavour: 'affine:list';
      type: 'bulleted' | 'numbered' | 'todo';
      checked?: boolean;
      text: string;
    }
  | { flavour: 'affine:divider' };

/** one block per non-empty line (consecutive blank lines are dropped) */
export const parseMarkdownBlocks = (markdown: string): MarkdownBlock[] => {
  const blocks: MarkdownBlock[] = [];
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    let m: RegExpExecArray | null;
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      blocks.push({ flavour: 'affine:divider' });
    } else if ((m = /^\s*(#{1,6})\s+(.*)$/.exec(line))) {
      blocks.push({
        flavour: 'affine:paragraph',
        type: `h${m[1].length}`,
        text: m[2],
      });
    } else if ((m = /^\s*>\s?(.*)$/.exec(line))) {
      blocks.push({ flavour: 'affine:paragraph', type: 'quote', text: m[1] });
    } else if ((m = /^\s*[-*+]\s+\[( |x|X)\]\s+(.*)$/.exec(line))) {
      blocks.push({
        flavour: 'affine:list',
        type: 'todo',
        checked: m[1].toLowerCase() === 'x',
        text: m[2],
      });
    } else if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) {
      blocks.push({ flavour: 'affine:list', type: 'bulleted', text: m[1] });
    } else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) {
      blocks.push({ flavour: 'affine:list', type: 'numbered', text: m[1] });
    } else {
      blocks.push({ flavour: 'affine:paragraph', type: 'text', text: line });
    }
  }
  return blocks;
};

/**
 * Adds the blocks of `markdown` to the note `noteId`. `replaceId` (the empty
 * paragraph a new page starts with) is removed when something was written.
 */
export function writeMarkdownBlocks(
  store: Store,
  noteId: string,
  markdown: string,
  replaceId?: string
) {
  const blocks = parseMarkdownBlocks(markdown);
  if (!blocks.length) return;
  for (const block of blocks) {
    if (block.flavour === 'affine:divider') {
      store.addBlock('affine:divider', {}, noteId);
      continue;
    }
    const text = new Text(
      inlineDelta(block.text) as ConstructorParameters<typeof Text>[0]
    );
    if (block.flavour === 'affine:list') {
      store.addBlock(
        'affine:list',
        { type: block.type, checked: !!block.checked, text },
        noteId
      );
    } else {
      store.addBlock('affine:paragraph', { type: block.type, text }, noteId);
    }
  }
  const empty = replaceId ? store.getBlock(replaceId)?.model : null;
  if (empty) store.deleteBlock(empty);
}
