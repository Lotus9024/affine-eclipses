// EclipSes: one employee's block (header, 3 small cards, Agenda, Expediente)
// and its dialogs.
import { cssVar } from '@toeverything/theme';
import { cssVarV2 } from '@toeverything/theme/v2';
import { globalStyle, style, styleVariants } from '@vanilla-extract/css';

const mobile = 'screen and (max-width: 640px)';
// The block's own width, not the screen's: a wide screen can still hold a
// narrow page (Fold or tablet with the sidebar open, split view).
const narrow = 'eclipses-employee (width <= 640px)';
const touch = '(pointer: coarse)';
const soft = 'color-mix(in srgb, currentColor 6%, transparent)';
const line = cssVarV2('layer/insideBorder/border');
const separator = 'color-mix(in srgb, currentColor 30%, transparent)';
const secondary = cssVarV2('text/secondary');
const tertiary = cssVarV2('text/tertiary');

export const container = style({
  display: 'flex',
  width: '100%',
  minWidth: 0,
  justifyContent: 'center',
  // long one-line texts must not widen the page on phones
  contain: 'inline-size',
  containerType: 'inline-size',
  containerName: 'eclipses-employee',
});

export const root = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  width: '100%',
  minWidth: 0,
  maxWidth: cssVar('editorWidth'),
  padding: `4px ${cssVar('editorSidePadding', '24px')} 16px`,
  boxSizing: 'border-box',
  color: cssVarV2('text/primary'),
  fontSize: 14,
  // same side margin as the page text on a narrow page (the editor does this)
  '@container': { 'viewport (width <= 640px)': { padding: '4px 24px 16px' } },
  '@media': {
    [mobile]: {
      // stronger than the container rule above: the phone app keeps 16px
      selectors: {
        [`${container} &`]: { padding: '4px 16px 12px', gap: 12 },
      },
    },
  },
});

// finger-sized buttons on touch screens (phones, Fold, tablets)
globalStyle(`${root} button`, {
  '@media': { [touch]: { minHeight: 36, minWidth: 36 } },
});

export const toolbar = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  flexWrap: 'wrap',
  gap: 8,
  minHeight: 28,
});

export const empty = style({
  padding: '6px 0',
  color: tertiary,
  fontSize: 13,
});

// ---- block
export const block = style({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  // no frame around each employee: a clear line and room between them
  // (stronger than the dividers inside a block, so each person reads apart)
  selectors: {
    '&[data-framed="true"]': { padding: '8px 0 20px' },
    '&[data-framed="true"] + &[data-framed="true"]': {
      marginTop: 6,
      paddingTop: 30,
      borderTop: `2px solid ${separator}`,
    },
  },
  '@container': {
    [narrow]: {
      selectors: {
        '&[data-framed="true"] + &[data-framed="true"]': { paddingTop: 22 },
      },
    },
  },
});

export const head = style({
  display: 'flex',
  alignItems: 'center',
  gap: 20,
  minWidth: 0,
  cursor: 'pointer',
  userSelect: 'none',
  WebkitTapHighlightColor: 'transparent',
  '@container': { [narrow]: { gap: 14 } },
});

export const photo = style({
  width: 84,
  height: 84,
  borderRadius: 18,
  objectFit: 'cover',
  flexShrink: 0,
  background: cssVarV2('layer/background/secondary'),
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 30,
  fontWeight: 600,
  color: secondary,
  overflow: 'hidden',
  '@container': {
    [narrow]: { width: 64, height: 64, fontSize: 24, borderRadius: 14 },
  },
});

export const headText = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 1,
  flex: 1,
  minWidth: 0,
});

export const nameLine = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
});

export const name = style({
  fontSize: 30,
  fontWeight: 700,
  lineHeight: '38px',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  '@container': { [narrow]: { fontSize: 24, lineHeight: '30px' } },
});

export const date = style({
  display: 'flex',
  alignItems: 'baseline',
  flexWrap: 'wrap',
  columnGap: 10,
  fontSize: 16,
  color: secondary,
});

export const backToday = style({
  padding: 0,
  border: 'none',
  background: 'none',
  font: 'inherit',
  fontSize: 13,
  fontWeight: 500,
  color: cssVarV2('text/link'),
  cursor: 'pointer',
});

// ---- "‹ Ciclo Novembro/Dezembro ›" on "Funcionários"
export const cycleNav = style({
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  minWidth: 0,
  marginRight: 'auto',
});

export const cycleLabel = style({
  fontSize: 15,
  fontWeight: 600,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
});

export const headActions = style({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  flexShrink: 0,
});

export const body = style({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  paddingTop: 18,
  '@container': { [narrow]: { paddingTop: 14 } },
});

// ---- the 3 small cards
export const cards = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  gap: 10,
  '@container': { [narrow]: { gap: 6 } },
});

export const card = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  minWidth: 0,
  padding: '10px 12px',
  borderRadius: 10,
  background: soft,
  '@container': { [narrow]: { padding: '9px 9px' } },
});

export const cardLabel = style({
  fontSize: 11,
  fontWeight: 500,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  color: tertiary,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

export const cardValue = style({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  fontSize: 20,
  fontWeight: 600,
  lineHeight: '26px',
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  minWidth: 0,
  '@container': { [narrow]: { fontSize: 17, lineHeight: '22px' } },
});

export const cardStatus = style({
  fontSize: 15,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  '@container': { [narrow]: { fontSize: 13 } },
});

export const cardSub = style({
  fontSize: 12,
  color: tertiary,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  '@container': { [narrow]: { fontSize: 11 } },
});

export const clockButton = style({
  marginTop: 8,
  alignSelf: 'flex-start',
  // never wider than its card, whatever the screen
  minWidth: 'min(110px, 100%)',
  maxWidth: '100%',
  '@container': {
    [narrow]: { alignSelf: 'stretch', minWidth: 0, padding: '0 6px' },
  },
  '@media': { [touch]: { height: 36 } },
});

export const dot = style({
  width: 8,
  height: 8,
  borderRadius: '50%',
  flexShrink: 0,
  background: cssVarV2('text/disable'),
});

export const dotLive = style({
  background: '#2fb36d',
  boxShadow: '0 0 0 3px color-mix(in srgb, #2fb36d 22%, transparent)',
});

const toneColor = {
  bad: '#e5484d',
  warn: '#d99a00',
  good: '#2fb36d',
  none: secondary,
};

export const tone = styleVariants(toneColor, color => ({ color }));

// ---- sections (Agenda, Expediente)
export const divider = style({
  height: 1,
  background: line,
  margin: '18px 0 10px',
  '@container': { [narrow]: { margin: '14px 0 8px' } },
});

export const sectionHead = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minHeight: 26,
  cursor: 'pointer',
  userSelect: 'none',
  WebkitTapHighlightColor: 'transparent',
});

export const sectionTitle = style({
  flex: 1,
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  color: tertiary,
});

export const sectionCount = style({
  marginLeft: 8,
  fontWeight: 500,
  letterSpacing: 0,
});

export const sectionBody = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  paddingTop: 4,
  minWidth: 0,
});

export const sectionFoot = style({
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 12,
  minWidth: 0,
});

// ---- agenda
export const taskList = style({ display: 'flex', flexDirection: 'column' });

export const task = style({
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minHeight: 34,
  padding: '2px 4px',
  margin: '0 -4px',
  borderRadius: 6,
  minWidth: 0,
  selectors: { '&:hover': { background: soft } },
});

export const taskTitle = style({
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  cursor: 'pointer',
});

export const taskDone = style({
  color: tertiary,
  textDecoration: 'line-through',
});

export const taskMeta = style({
  flexShrink: 0,
  fontSize: 12,
  color: tertiary,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  maxWidth: 140,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

export const taskMenu = style({
  flexShrink: 0,
  opacity: 0,
  transition: 'opacity .12s',
  selectors: {
    [`${task}:hover &, &[data-state="open"], &:focus-visible`]: { opacity: 1 },
  },
  '@media': { '(hover: none)': { opacity: 0.5 } },
});

// ---- expediente summary
export const lines = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  minWidth: 0,
  fontSize: 13,
  color: secondary,
  lineHeight: '20px',
  paddingTop: 3,
});

export const lineStrong = style({ color: cssVarV2('text/primary') });

export const warnText = style({ color: '#d99a00' });

// ---- dialogs
export const form = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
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
  gap: 5,
  minWidth: 0,
  fontSize: 12,
  selectors: { [`${fieldRow} > &`]: { flex: '1 1 130px' } },
  color: secondary,
});

export const inline = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  minWidth: 0,
});

export const muted = style({ color: secondary, fontSize: 13 });
export const hint = style({ color: tertiary, fontSize: 12 });

export const error = style({ color: cssVarV2('status/error'), fontSize: 13 });

export const formActions = style({
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  paddingTop: 4,
});

export const switchRow = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  fontSize: 14,
  color: cssVarV2('text/primary'),
});

// config modal
export const configBody = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 0,
  padding: '4px 0 0',
  overflowY: 'auto',
  minHeight: 0,
});

export const configSection = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  minWidth: 0,
  padding: '16px 0',
  borderTop: `1px solid ${line}`,
  selectors: { '&:first-child': { borderTop: 'none', paddingTop: 4 } },
});

export const configTitle = style({
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  color: tertiary,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  minHeight: 24,
  flexWrap: 'wrap',
});

export const configGrid = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: 14,
  '@media': { [mobile]: { gridTemplateColumns: 'minmax(0, 1fr)' } },
});

export const timeRange = style({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
  maxWidth: 320,
  alignItems: 'center',
  gap: 8,
  color: tertiary,
  fontSize: 12,
});

export const configFooter = style({
  display: 'flex',
  justifyContent: 'flex-end',
  flexWrap: 'wrap',
  gap: 8,
  paddingTop: 16,
  borderTop: `1px solid ${line}`,
});

export const nav = style({
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  flexShrink: 0,
  textTransform: 'none',
  letterSpacing: 0,
});

export const navLabel = style({
  minWidth: 104,
  fontSize: 13,
  fontVariantNumeric: 'tabular-nums',
  color: secondary,
});

export const records = style({ display: 'flex', flexDirection: 'column' });

export const record = style({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto 28px',
  alignItems: 'center',
  columnGap: 12,
  minHeight: 40,
  padding: '4px 0',
  borderBottom: `1px solid ${soft}`,
  fontVariantNumeric: 'tabular-nums',
  fontSize: 13,
});

export const recordMain = style({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
});

export const recordDate = style({ fontWeight: 500 });

export const recordTimes = style({
  color: secondary,
  fontSize: 12,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

export const recordTotal = style({ fontWeight: 600, textAlign: 'right' });

export const openText = style({ color: '#2fb36d', fontWeight: 500 });

export const inputSuffix = style({
  paddingRight: 10,
  fontSize: 12,
  color: tertiary,
  whiteSpace: 'nowrap',
});

export const footerError = style({
  flex: 1,
  alignSelf: 'center',
  minWidth: 0,
  fontSize: 12,
  color: cssVarV2('status/error'),
});
