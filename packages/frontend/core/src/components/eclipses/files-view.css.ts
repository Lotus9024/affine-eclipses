import { cssVarV2 } from '@toeverything/theme/v2';
import { globalStyle, style } from '@vanilla-extract/css';

export const root = style({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  width: '100%',
  minHeight: '100%',
  padding: '20px 24px 48px',
  boxSizing: 'border-box',
  '@media': {
    'screen and (max-width: 640px)': {
      padding: '12px 16px 96px',
      gap: 12,
    },
  },
});

export const toolbar = style({
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  flexWrap: 'wrap',
});

export const search = style({
  flex: '1 1 220px',
  minWidth: 0,
  height: 36,
  padding: '0 12px',
  borderRadius: 8,
  border: `1px solid ${cssVarV2('layer/insideBorder/border')}`,
  background: cssVarV2('layer/background/primary'),
  color: cssVarV2('text/primary'),
  fontSize: 14,
  outline: 'none',
  selectors: {
    '&::placeholder': { color: cssVarV2('text/placeholder') },
    '&:focus': { borderColor: cssVarV2('button/primary') },
  },
});

export const hiddenInput = style({ display: 'none' });

export const chips = style({
  display: 'flex',
  gap: 8,
  overflowX: 'auto',
  paddingBottom: 2,
  scrollbarWidth: 'none',
  selectors: { '&::-webkit-scrollbar': { display: 'none' } },
});

export const chip = style({
  flexShrink: 0,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  height: 32,
  padding: '0 12px',
  borderRadius: 16,
  border: `1px solid ${cssVarV2('layer/insideBorder/border')}`,
  background: cssVarV2('layer/background/primary'),
  color: cssVarV2('text/secondary'),
  fontSize: 13,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  selectors: {
    '&:hover': { background: cssVarV2('layer/background/hoverOverlay') },
    '&[data-active="true"]': {
      background: cssVarV2('button/primary'),
      borderColor: cssVarV2('button/primary'),
      color: cssVarV2('button/pureWhiteText'),
    },
  },
});

export const chipCount = style({
  fontSize: 12,
  opacity: 0.75,
});

export const grid = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
  gap: 16,
  '@media': {
    'screen and (max-width: 640px)': {
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
      gap: 10,
    },
  },
});

export const card = style({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  borderRadius: 12,
  overflow: 'hidden',
  border: `1px solid ${cssVarV2('layer/insideBorder/border')}`,
  background: cssVarV2('layer/background/primary'),
});

export const preview = style({
  position: 'relative',
  aspectRatio: '4 / 3',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: cssVarV2('layer/background/secondary'),
  overflow: 'hidden',
  cursor: 'pointer',
});

globalStyle(`${preview} img, ${preview} video`, {
  width: '100%',
  height: '100%',
  objectFit: 'contain',
});

export const extBadge = style({
  padding: '6px 12px',
  borderRadius: 8,
  background: cssVarV2('layer/background/tertiary'),
  color: cssVarV2('text/secondary'),
  fontSize: 14,
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: 0.5,
});

export const info = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  padding: '10px 12px 4px',
  minWidth: 0,
});

export const name = style({
  fontSize: 14,
  fontWeight: 500,
  color: cssVarV2('text/primary'),
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const meta = style({
  fontSize: 12,
  color: cssVarV2('text/secondary'),
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const actions = style({
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '6px 8px 10px 12px',
});

export const copyButton = style({
  flex: 1,
  minWidth: 0,
});

export const empty = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  padding: '64px 16px',
  textAlign: 'center',
  color: cssVarV2('text/secondary'),
  fontSize: 14,
  borderRadius: 12,
  border: `1px dashed ${cssVarV2('layer/insideBorder/border')}`,
});

export const dropOverlay = style({
  position: 'absolute',
  inset: 8,
  zIndex: 2,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 12,
  border: `2px dashed ${cssVarV2('button/primary')}`,
  background: cssVarV2('layer/background/hoverOverlay'),
  color: cssVarV2('text/primary'),
  fontSize: 16,
  fontWeight: 600,
  pointerEvents: 'none',
});
