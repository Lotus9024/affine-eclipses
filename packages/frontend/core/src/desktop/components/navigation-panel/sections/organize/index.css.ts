import { cssVarV2 } from '@toeverything/theme/v2';
import { style } from '@vanilla-extract/css';

// EclipSes: line between the top-level brand folders, with room around it
export const brandDivider = style({
  height: 1,
  margin: '14px 8px',
  backgroundColor: cssVarV2.layer.insideBorder.border,
});
