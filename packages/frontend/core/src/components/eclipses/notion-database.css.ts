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
