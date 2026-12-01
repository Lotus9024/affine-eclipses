// EclipSes: "Funcionários" page panel (list of a brand's employees).
import { cssVar } from '@toeverything/theme';
import { cssVarV2 } from '@toeverything/theme/v2';
import { globalStyle, style } from '@vanilla-extract/css';

const border = cssVarV2('layer/insideBorder/border');
const mobile = 'screen and (max-width: 520px)';

export const container = style({
  display: 'flex',
  width: '100%',
  justifyContent: 'center',
});

export const root = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  width: '100%',
  maxWidth: cssVar('editorWidth'),
  padding: `8px ${cssVar('editorSidePadding', '24px')} 20px`,
  boxSizing: 'border-box',
  '@media': { [mobile]: { padding: '8px 16px 16px' } },
  color: cssVarV2('text/primary'),
  fontSize: 14,
});

export const header = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
});

export const heading = style({
  fontSize: 20,
  fontWeight: 600,
  lineHeight: '28px',
  display: 'flex',
  alignItems: 'baseline',
  gap: 8,
});

export const count = style({
  fontSize: 14,
  fontWeight: 400,
  color: cssVarV2('text/secondary'),
});

export const empty = style({
  padding: '24px 16px',
  border: `1px dashed ${border}`,
  borderRadius: 8,
  color: cssVarV2('text/secondary'),
  textAlign: 'center',
});

export const grid = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
  gap: 12,
  '@media': {
    [mobile]: {
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
      gap: 8,
    },
  },
});

export const card = style({
  border: `1px solid ${border}`,
  borderRadius: 10,
  background: cssVarV2('layer/background/primary'),
  overflow: 'hidden',
  minWidth: 0,
  selectors: {
    '&[data-open="true"]': {
      gridColumn: '1 / -1',
      boxShadow: '0 2px 10px rgba(0,0,0,0.06)',
    },
  },
});

export const cardHead = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 10,
  width: '100%',
  padding: '20px 12px 16px',
  background: 'transparent',
  border: 'none',
  cursor: 'pointer',
  color: 'inherit',
  font: 'inherit',
  WebkitTapHighlightColor: 'transparent',
  touchAction: 'manipulation',
  ':hover': { background: cssVarV2('layer/background/hoverOverlay') },
  selectors: {
    [`${card}[data-open="true"] &`]: {
      flexDirection: 'row',
      justifyContent: 'flex-start',
      padding: '14px 16px',
      gap: 14,
      borderBottom: `1px solid ${border}`,
    },
  },
});

export const photo = style({
  width: 96,
  height: 96,
  borderRadius: '50%',
  objectFit: 'cover',
  flexShrink: 0,
  background: cssVarV2('layer/background/secondary'),
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 36,
  fontWeight: 600,
  color: cssVarV2('text/secondary'),
  overflow: 'hidden',
  '@media': {
    [mobile]: { width: 80, height: 80, fontSize: 30 },
  },
  selectors: {
    [`${card}[data-open="true"] &`]: { width: 56, height: 56, fontSize: 22 },
  },
});

export const name = style({
  fontSize: 18,
  fontWeight: 600,
  lineHeight: '24px',
  textAlign: 'center',
  wordBreak: 'break-word',
  selectors: {
    [`${card}[data-open="true"] &`]: { fontSize: 20, textAlign: 'left' },
  },
});

export const subtitle = style({
  fontSize: 12,
  color: cssVarV2('text/secondary'),
  textAlign: 'center',
  selectors: {
    [`${card}[data-open="true"] &`]: { textAlign: 'left' },
  },
});

export const headText = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  minWidth: 0,
});

export const body = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  padding: '12px 16px 16px',
  '@media': {
    [mobile]: { padding: '10px 12px 14px' },
  },
});

export const actions = style({
  display: 'flex',
  gap: 8,
  flexWrap: 'wrap',
  paddingBottom: 8,
});

export const section = style({
  borderTop: `1px solid ${border}`,
  paddingTop: 12,
  marginTop: 8,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
});

export const sectionTitle = style({
  fontSize: 15,
  fontWeight: 600,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  flexWrap: 'wrap',
});

export const hint = style({
  fontSize: 12,
  fontWeight: 400,
  color: cssVarV2('text/secondary'),
});

export const field = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  minWidth: 0,
});

export const label = style({
  fontSize: 12,
  fontWeight: 500,
  color: cssVarV2('text/secondary'),
});

export const row = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
});

export const fields = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
  gap: 14,
});

export const nativeInput = style({
  height: 32,
  padding: '0 8px',
  borderRadius: 6,
  border: `1px solid ${border}`,
  background: cssVarV2('layer/background/primary'),
  color: cssVarV2('text/primary'),
  font: 'inherit',
  fontSize: 14,
  minWidth: 0,
  outline: 'none',
  ':focus': { borderColor: cssVarV2('button/primary') },
});

export const smallInput = style([nativeInput, { width: 72 }]);
export const timeInput = style([nativeInput, { width: 110 }]);
export const dateInput = style([nativeInput, { width: 150 }]);
export const typeInput = style([nativeInput, { width: 140 }]);

export const chips = style({
  display: 'flex',
  gap: 4,
  flexWrap: 'wrap',
});

export const chip = style({
  minWidth: 36,
  height: 28,
  padding: '0 7px',
  borderRadius: 14,
  border: `1px solid ${border}`,
  background: 'transparent',
  color: cssVarV2('text/secondary'),
  font: 'inherit',
  fontSize: 12,
  cursor: 'pointer',
  WebkitTapHighlightColor: 'transparent',
  touchAction: 'manipulation',
  selectors: {
    '&[data-active="true"]': {
      background: cssVarV2('button/primary'),
      borderColor: cssVarV2('button/primary'),
      color: cssVarV2('button/pureWhiteText'),
    },
    '&:disabled': { cursor: 'default', opacity: 0.7 },
  },
});

export const taskList = style({
  display: 'flex',
  flexDirection: 'column',
  border: `1px solid ${border}`,
  borderRadius: 8,
  overflow: 'hidden',
});

export const task = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: '10px 12px',
  selectors: {
    '& + &': { borderTop: `1px solid ${border}` },
  },
});

export const taskTop = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
});

export const taskTitle = style([
  nativeInput,
  {
    flex: 1,
    border: '1px solid transparent',
    background: 'transparent',
    fontWeight: 500,
    ':hover': { borderColor: border },
  },
]);

export const taskMeta = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
});

export const segmented = style({
  display: 'inline-flex',
  border: `1px solid ${border}`,
  borderRadius: 6,
  overflow: 'hidden',
  flexShrink: 0,
});

export const segment = style({
  height: 28,
  padding: '0 10px',
  border: 'none',
  background: 'transparent',
  color: cssVarV2('text/secondary'),
  font: 'inherit',
  fontSize: 12,
  cursor: 'pointer',
  touchAction: 'manipulation',
  selectors: {
    '&[data-active="true"]': {
      background: cssVarV2('layer/background/secondary'),
      color: cssVarV2('text/primary'),
      fontWeight: 600,
    },
  },
});

export const summary = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
  gap: 8,
  '@media': {
    [mobile]: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
  },
});

export const stat = style({
  borderRadius: 8,
  background: cssVarV2('layer/background/secondary'),
  padding: '10px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  minWidth: 0,
});

export const statValue = style({
  fontSize: 18,
  fontWeight: 600,
});

export const progress = style({
  height: 6,
  borderRadius: 3,
  background: cssVarV2('layer/background/secondary'),
  overflow: 'hidden',
});

export const progressBar = style({
  height: '100%',
  borderRadius: 3,
  background: cssVarV2('button/primary'),
});

export const account = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
});

export const accountText = style({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  fontSize: 13,
});

export const ellipsis = style({
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const memberList = style({
  display: 'flex',
  flexDirection: 'column',
  maxHeight: 220,
  overflowY: 'auto',
  border: `1px solid ${border}`,
  borderRadius: 8,
});

export const memberItem = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 10px',
  border: 'none',
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
  touchAction: 'manipulation',
  ':hover': { background: cssVarV2('layer/background/hoverOverlay') },
  selectors: {
    '&[data-active="true"]': {
      background: cssVarV2('layer/background/secondary'),
    },
  },
});

export const modalBody = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  paddingTop: 8,
});

export const photoPicker = style({
  display: 'flex',
  alignItems: 'center',
  gap: 16,
  flexWrap: 'wrap',
});

export const photoButton = style({
  padding: 0,
  border: 'none',
  background: 'transparent',
  borderRadius: '50%',
  cursor: 'pointer',
});

export const footer = style({
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  flexWrap: 'wrap',
});

export const error = style({
  fontSize: 12,
  color: cssVarV2('status/error'),
});

globalStyle(`${root} input[type="time"], ${root} input[type="date"]`, {
  colorScheme: 'light dark',
});
