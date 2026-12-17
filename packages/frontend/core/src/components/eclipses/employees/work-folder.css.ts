// EclipSes: "Pasta de trabalho" line of the Funcionários / Pendências panels.
import { cssVarV2 } from '@toeverything/theme/v2';
import { style } from '@vanilla-extract/css';

export const bar = style({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: 8,
  fontSize: 13,
  color: cssVarV2('text/secondary'),
});

export const warning = style({
  color: cssVarV2('status/error'),
  fontWeight: 500,
});

export const icon = style({
  width: 16,
  height: 16,
  flexShrink: 0,
});
