import { cssVarV2 } from '@toeverything/theme/v2';
import { style } from '@vanilla-extract/css';

// EclipSes: sidebar configuration mode (Others > Sidebar)

/** line between the top-level folders, with room around it */
export const divider = style({
  height: 1,
  margin: '14px 8px',
  backgroundColor: cssVarV2.layer.insideBorder.border,
});

/** a divider row while configuring: the line with its buttons */
export const dividerRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  height: 28,
  margin: '2px 0',
  padding: '0 4px 0 8px',
  borderRadius: 4,
  selectors: {
    '&:hover': {
      backgroundColor: cssVarV2.layer.background.hoverOverlay,
    },
  },
});

export const dividerLine = style({
  flex: 1,
  height: 1,
  marginRight: 6,
  backgroundColor: cssVarV2.layer.insideBorder.border,
});

export const editBar = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  margin: '4px 0 8px',
  padding: '6px 6px 6px 10px',
  borderRadius: 8,
  fontSize: 12,
  lineHeight: '18px',
  color: cssVarV2.text.secondary,
  backgroundColor: cssVarV2.layer.background.secondary,
  border: `1px solid ${cssVarV2.layer.insideBorder.border}`,
});

export const editBarText = style({
  flex: 1,
  minWidth: 0,
});

export const addDivider = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  width: '100%',
  height: 30,
  margin: '8px 0 4px',
  borderRadius: 6,
  fontSize: 12,
  color: cssVarV2.text.secondary,
  border: `1px dashed ${cssVarV2.layer.insideBorder.border}`,
  background: 'transparent',
  cursor: 'pointer',
  selectors: {
    '&:hover': {
      color: cssVarV2.text.primary,
      backgroundColor: cssVarV2.layer.background.hoverOverlay,
    },
  },
});

/** delete button of a tree row, always visible in the mode */
export const rowDelete = style({
  flexShrink: 0,
  marginLeft: 4,
  color: cssVarV2.icon.secondary,
  selectors: {
    '&:hover': {
      color: cssVarV2.status.error,
    },
  },
});
