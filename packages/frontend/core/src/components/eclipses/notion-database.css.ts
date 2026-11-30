// EclipSes: database tables closer to Notion — no generic row icon, softer
// grid lines and a lighter header.
import { globalStyle } from '@vanilla-extract/css';

const soft = 'color-mix(in srgb, currentColor 9%, transparent)';

// the "T" icon before every row title (a page icon is kept)
globalStyle(
  'affine-database data-view-header-area-text > div:has(> svg > path[d^="M3.25 4A"])',
  { display: 'none' }
);
globalStyle('affine-database data-view-table-row.database-row', {
  borderBottomColor: `${soft} !important`,
});
globalStyle('affine-database .affine-database-column-header', {
  borderBottomColor: `${soft} !important`,
});
globalStyle('affine-database .affine-database-column-type-icon', {
  opacity: 0.55,
});
globalStyle('affine-database .affine-database-column-text-content', {
  fontSize: 13,
  fontWeight: 500,
  color: 'var(--affine-text-secondary-color)',
});
// vertical column separators
globalStyle('affine-database .css-1lj28in', { opacity: 0.35 });

// Like Notion: every cell shows one line, cut with "…"; the whole content
// shows while editing the cell or when the row/page is opened.
const tableCell =
  'affine-database dv-table-view-cell-container:not([data-editing="true"])';
globalStyle(tableCell, { maxHeight: 34, overflow: 'hidden' });
globalStyle(`${tableCell} *`, {
  whiteSpace: 'nowrap !important' as 'nowrap',
  wordBreak: 'normal !important' as 'normal',
  overflowWrap: 'normal !important' as 'normal',
});
globalStyle(`${tableCell} :is(.inline-editor, rich-text)`, {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});
globalStyle(`${tableCell} v-line:not(:first-of-type)`, { display: 'none' });

// board cards: each field on one line too
const kanbanCell =
  'affine-data-view-kanban-cell:not([data-editing="true"]):not(.editing)';
globalStyle(kanbanCell, { maxHeight: 28, overflow: 'hidden' });
globalStyle(`${kanbanCell} *`, {
  whiteSpace: 'nowrap !important' as 'nowrap',
  wordBreak: 'normal !important' as 'normal',
});
globalStyle(`${kanbanCell} :is(.inline-editor, rich-text)`, {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});
globalStyle(`${kanbanCell} v-line:not(:first-of-type)`, { display: 'none' });

// the generic "T" icon in board cards too
globalStyle(
  'affine-data-view-kanban-card :is(div, span):has(> svg > path[d^="M3.25 4A"])',
  { display: 'none' }
);
