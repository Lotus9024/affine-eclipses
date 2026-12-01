// EclipSes: one employee's panel (clock in/out, agenda, work cycle).
import { cssVar } from '@toeverything/theme';
import { cssVarV2 } from '@toeverything/theme/v2';
import { style, styleVariants } from '@vanilla-extract/css';

const mobile = 'screen and (max-width: 640px)';
const soft = 'color-mix(in srgb, currentColor 9%, transparent)';
const border = cssVarV2('layer/insideBorder/border');

export const container = style({
  display: 'flex',
  width: '100%',
  minWidth: 0,
  justifyContent: 'center',
  // long one-line texts must not widen the page on phones
  contain: 'inline-size',
});

export const root = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 22,
  width: '100%',
  minWidth: 0,
  maxWidth: cssVar('editorWidth'),
  padding: `4px ${cssVar('editorSidePadding', '24px')} 16px`,
  boxSizing: 'border-box',
  color: cssVarV2('text/primary'),
  fontSize: 14,
  '@media': { [mobile]: { padding: '4px 24px 12px', gap: 18 } },
});

export const section = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  minWidth: 0,
});

export const sectionHead = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  minHeight: 30,
  paddingBottom: 6,
  borderBottom: `1px solid ${soft}`,
});

export const sectionTitle = style({
  fontSize: 15,
  fontWeight: 600,
  margin: 0,
});

export const muted = style({
  color: cssVarV2('text/secondary'),
  fontSize: 13,
});

export const hint = style({
  color: cssVarV2('text/tertiary'),
  fontSize: 12,
  lineHeight: '18px',
});

export const notice = style({
  padding: '8px 12px',
  borderRadius: 8,
  fontSize: 13,
  lineHeight: '20px',
  background: 'color-mix(in srgb, #f5a524 13%, transparent)',
  color: cssVarV2('text/primary'),
});

// ---- clock in/out
export const clockCard = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '14px 16px',
  borderRadius: 10,
  border: `1px solid ${border}`,
  background: cssVarV2('layer/background/secondary'),
  flexWrap: 'wrap',
  '@media': {
    [mobile]: { flexDirection: 'column', alignItems: 'stretch' },
  },
});

export const clockInfo = style({
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  minWidth: 0,
});

export const dot = style({
  width: 10,
  height: 10,
  borderRadius: '50%',
  flexShrink: 0,
  background: cssVarV2('text/disable'),
});

export const dotLive = style({
  background: '#2fb36d',
  boxShadow: '0 0 0 4px color-mix(in srgb, #2fb36d 22%, transparent)',
});

export const clockText = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  minWidth: 0,
});

export const clockMain = style({ fontSize: 15, fontWeight: 600 });

export const clockButton = style({
  minWidth: 210,
  '@media': { [mobile]: { width: '100%' } },
});

// ---- dialog form
export const form = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  padding: '4px 0 8px',
});

export const fieldRow = style({
  display: 'flex',
  gap: 10,
  flexWrap: 'wrap',
});

export const field = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  minWidth: 0,
  fontSize: 12,
  selectors: { [`${fieldRow} > &`]: { flex: '1 1 130px' } },
  color: cssVarV2('text/secondary'),
});

export const input = style({
  height: 36,
  padding: '0 10px',
  borderRadius: 8,
  border: `1px solid ${border}`,
  background: cssVarV2('layer/background/primary'),
  color: cssVarV2('text/primary'),
  fontSize: 14,
  outline: 'none',
  minWidth: 0,
  width: '100%',
  boxSizing: 'border-box',
  fontFamily: 'inherit',
  colorScheme: 'light dark',
  selectors: {
    '&:focus': { borderColor: cssVarV2('button/primary') },
    '&::placeholder': { color: cssVarV2('text/placeholder') },
  },
});

export const error = style({ color: cssVarV2('status/error'), fontSize: 13 });

export const formActions = style({
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  paddingTop: 4,
});

// ---- navigation ‹ x ›
export const nav = style({
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  flexShrink: 0,
});

export const navLabel = style({
  minWidth: 96,
  textAlign: 'center',
  fontSize: 13,
  color: cssVarV2('text/secondary'),
  background: 'none',
  border: 'none',
  cursor: 'pointer',
  padding: '2px 6px',
  borderRadius: 4,
  fontFamily: 'inherit',
  selectors: { '&:hover': { background: soft } },
});

// ---- agenda
export const taskList = style({
  display: 'flex',
  flexDirection: 'column',
});

export const task = style({
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minHeight: 36,
  padding: '4px',
  borderRadius: 6,
  selectors: { '&:hover': { background: soft } },
});

export const taskTitle = style({
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const taskDone = style({
  color: cssVarV2('text/secondary'),
  textDecoration: 'line-through',
});

export const taskTime = style({
  fontVariantNumeric: 'tabular-nums',
  color: cssVarV2('text/secondary'),
  fontSize: 13,
  width: 42,
  flexShrink: 0,
});

export const tag = style({
  flexShrink: 0,
  padding: '1px 8px',
  borderRadius: 4,
  fontSize: 12,
  background: 'color-mix(in srgb, #3b82f6 14%, transparent)',
  color: cssVarV2('text/primary'),
  maxWidth: 120,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const addRow = style({
  display: 'flex',
  gap: 8,
  alignItems: 'center',
  flexWrap: 'wrap',
});

export const addTitle = style({ flex: '1 1 200px', width: 'auto' });
export const addTime = style({ flex: '0 0 110px', width: 'auto' });

export const addButton = style({
  alignSelf: 'flex-start',
  background: 'none',
  border: 'none',
  padding: '4px 6px',
  borderRadius: 6,
  cursor: 'pointer',
  fontSize: 13,
  fontFamily: 'inherit',
  color: cssVarV2('text/secondary'),
  selectors: { '&:hover': { background: soft } },
});

// ---- cycle
export const cards = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
  gap: 10,
  '@media': {
    [mobile]: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 },
  },
});

export const card = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  padding: '12px 14px',
  borderRadius: 10,
  border: `1px solid ${border}`,
  minWidth: 0,
});

export const cardLabel = style({
  fontSize: 12,
  color: cssVarV2('text/secondary'),
});

export const cardValue = style({
  fontSize: 22,
  fontWeight: 600,
  lineHeight: '28px',
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  '@media': { [mobile]: { fontSize: 19 } },
});

export const cardSub = style({
  fontSize: 12,
  color: cssVarV2('text/tertiary'),
});

const toneColor = {
  bad: '#e5484d',
  warn: '#d99a00',
  good: '#2fb36d',
  none: cssVarV2('text/secondary'),
};

export const tone = styleVariants(toneColor, color => ({ color }));

export const toneBg = styleVariants(toneColor, color => ({
  background: color,
}));

export const progress = style({
  position: 'relative',
  height: 8,
  borderRadius: 4,
  background: soft,
});

export const progressFill = style({
  height: '100%',
  borderRadius: 4,
  maxWidth: '100%',
  transition: 'width .3s',
});

export const progressMark = style({
  position: 'absolute',
  top: -3,
  width: 2,
  height: 14,
  borderRadius: 1,
  background: cssVarV2('text/secondary'),
  transform: 'translateX(-1px)',
});

export const progressLegend = style({
  display: 'flex',
  justifyContent: 'space-between',
  gap: 8,
  flexWrap: 'wrap',
});

// ---- records
export const records = style({ display: 'flex', flexDirection: 'column' });

const columns = '1.3fr 1fr 1fr 0.8fr 0.9fr 64px';

export const recordHead = style({
  display: 'grid',
  gridTemplateColumns: columns,
  gap: 8,
  padding: '4px 4px 6px',
  fontSize: 12,
  color: cssVarV2('text/secondary'),
  borderBottom: `1px solid ${soft}`,
  '@media': { [mobile]: { display: 'none' } },
});

export const record = style({
  display: 'grid',
  gridTemplateColumns: columns,
  gridTemplateAreas: '"date in out pause total actions"',
  alignItems: 'center',
  gap: 8,
  minHeight: 36,
  padding: '4px',
  borderBottom: `1px solid ${soft}`,
  fontVariantNumeric: 'tabular-nums',
  fontSize: 13,
  '@media': {
    [mobile]: {
      gridTemplateColumns: '1fr auto auto',
      gridTemplateAreas: '"date total actions" "times times actions"',
      columnGap: 10,
      rowGap: 2,
      padding: '8px 4px',
    },
  },
});

export const area = styleVariants({
  times: {
    display: 'contents',
    '@media': {
      [mobile]: {
        gridArea: 'times',
        display: 'flex',
        flexWrap: 'wrap',
        columnGap: 14,
        rowGap: 2,
        color: cssVarV2('text/secondary'),
      },
    },
  },
  date: { gridArea: 'date', fontWeight: 500 },
  in: { gridArea: 'in', whiteSpace: 'nowrap' },
  out: { gridArea: 'out', whiteSpace: 'nowrap' },
  pause: {
    gridArea: 'pause',
    whiteSpace: 'nowrap',
    color: cssVarV2('text/secondary'),
  },
  total: { gridArea: 'total', fontWeight: 600, textAlign: 'right' },
  actions: {
    gridArea: 'actions',
    display: 'flex',
    justifyContent: 'flex-end',
    gap: 2,
  },
});

export const mobileLabel = style({
  display: 'none',
  color: cssVarV2('text/tertiary'),
  marginRight: 4,
  '@media': { [mobile]: { display: 'inline' } },
});

export const openText = style({ color: '#2fb36d', fontWeight: 500 });

export const empty = style({
  padding: '10px 4px',
  color: cssVarV2('text/tertiary'),
  fontSize: 13,
});
