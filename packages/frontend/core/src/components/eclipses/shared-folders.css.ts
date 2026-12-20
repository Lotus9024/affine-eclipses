// EclipSes: folder shared between workspaces (sidebar mark and dialog).
import { cssVarV2 } from '@toeverything/theme/v2';
import { style } from '@vanilla-extract/css';

export const badge = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 16,
  height: 16,
  fontSize: 14,
  color: cssVarV2('icon/secondary'),
});

export const body = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
});

export const hint = style({
  fontSize: 13,
  lineHeight: '20px',
  color: cssVarV2('text/secondary'),
});

export const list = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  maxHeight: 280,
  overflowY: 'auto',
});

export const option = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  width: '100%',
  padding: '8px 10px',
  borderRadius: 8,
  border: `1px solid ${cssVarV2('layer/insideBorder/border')}`,
  background: 'transparent',
  color: cssVarV2('text/primary'),
  fontSize: 14,
  textAlign: 'left',
  cursor: 'pointer',
  selectors: {
    '&:hover': {
      background: cssVarV2('layer/background/hoverOverlay'),
    },
    '&[data-selected="true"]': {
      borderColor: cssVarV2('button/primary'),
      background: cssVarV2('layer/background/hoverOverlay'),
    },
  },
});

export const optionIcon = style({
  fontSize: 18,
  color: cssVarV2('icon/secondary'),
  flexShrink: 0,
});

export const optionName = style({
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const empty = style({
  padding: '16px 0',
  fontSize: 13,
  textAlign: 'center',
  color: cssVarV2('text/secondary'),
});

export const footer = style({
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  marginTop: 4,
});
