// EclipSes: shared pieces of the employees dialogs (photo picker, weekday
// chips, workspace members, register form).
import { cssVarV2 } from '@toeverything/theme/v2';
import { style } from '@vanilla-extract/css';

const border = cssVarV2('layer/insideBorder/border');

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

export const photo = style({
  width: 80,
  height: 80,
  borderRadius: 16,
  objectFit: 'cover',
  flexShrink: 0,
  background: cssVarV2('layer/background/secondary'),
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 28,
  fontWeight: 600,
  color: cssVarV2('text/secondary'),
  overflow: 'hidden',
});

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
  color: cssVarV2('text/primary'),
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
  borderRadius: 16,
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

/** small "IA" tag next to an AI employee's name */
export const aiBadge = style({
  display: 'inline-flex',
  alignItems: 'center',
  flexShrink: 0,
  height: 16,
  padding: '0 5px',
  borderRadius: 4,
  fontSize: 10,
  fontWeight: 700,
  lineHeight: '16px',
  letterSpacing: '0.04em',
  verticalAlign: 'middle',
  color: cssVarV2('button/primary'),
  background: `color-mix(in srgb, ${cssVarV2('button/primary')} 14%, transparent)`,
  selectors: {
    '&[data-size="large"]': {
      height: 20,
      padding: '0 7px',
      fontSize: 12,
      lineHeight: '20px',
      borderRadius: 5,
    },
  },
});

export const switchRow = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
});
