// EclipSes: date / time pickers of the employee dialogs and the collapsible
// area (smooth open/close) of the employee block.
import { cssVarV2 } from '@toeverything/theme/v2';
import { globalStyle, style } from '@vanilla-extract/css';

const line = cssVarV2('layer/insideBorder/border');
const tertiary = cssVarV2('text/tertiary');
const reduced = '(prefers-reduced-motion: reduce)';

// ---- trigger buttons (date and time)
export const trigger = style({
  justifyContent: 'flex-start',
  minWidth: 0,
  fontVariantNumeric: 'tabular-nums',
});

export const triggerBlock = style({ width: '100%' });

export const triggerEmpty = style({ color: cssVarV2('text/placeholder') });

export const datePanel = style({ padding: '12px 14px' });

// ---- time panel
export const timePanel = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  width: 188,
  padding: 10,
  boxSizing: 'border-box',
});

export const timeColumns = style({
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 6,
});

export const timeColumnLabel = style({
  fontSize: 11,
  fontWeight: 500,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  color: tertiary,
  textAlign: 'center',
  paddingBottom: 2,
});

export const timeColumn = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  height: 196,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  padding: 2,
  borderRadius: 8,
  border: `1px solid ${line}`,
  scrollbarWidth: 'thin',
});

export const timeOption = style({
  flexShrink: 0,
  height: 28,
  border: 'none',
  borderRadius: 6,
  background: 'transparent',
  color: cssVarV2('text/primary'),
  font: 'inherit',
  fontSize: 14,
  fontVariantNumeric: 'tabular-nums',
  cursor: 'pointer',
  touchAction: 'manipulation',
  selectors: {
    '&:hover': { background: cssVarV2('layer/background/hoverOverlay') },
    '&[data-active="true"]': {
      background: cssVarV2('button/primary'),
      color: cssVarV2('button/pureWhiteText'),
    },
  },
});

export const timeFoot = style({
  display: 'flex',
  justifyContent: 'space-between',
  gap: 6,
});

// ---- collapsible area: grid rows 0fr → 1fr + fade
export const collapse = style({
  display: 'grid',
  gridTemplateRows: '1fr',
  opacity: 1,
  transition:
    'grid-template-rows 200ms cubic-bezier(0.2, 0, 0, 1), opacity 160ms ease-out, visibility 0s linear 0s',
  selectors: {
    '&[data-collapsed="true"]': {
      gridTemplateRows: '0fr',
      opacity: 0,
      visibility: 'hidden',
      transition:
        'grid-template-rows 180ms cubic-bezier(0.2, 0, 0, 1), opacity 120ms ease-out, visibility 0s linear 180ms',
    },
  },
  '@media': { [reduced]: { transition: 'none' } },
});

export const collapseInner = style({
  minHeight: 0,
  minWidth: 0,
  selectors: {
    // clip only while closed or moving (keeps hover/focus rings when open)
    [`${collapse}[data-collapsed="true"] > &, ${collapse}[data-moving="true"] > &`]:
      { overflow: 'hidden' },
    // once closed, the browser skips laying out and painting what is inside
    [`${collapse}[data-collapsed="true"]:not([data-moving="true"]) > &`]: {
      contentVisibility: 'hidden',
    },
  },
});

// rotating arrow of the collapse buttons (an IconButton)
export const chevron = style({ flexShrink: 0 });
globalStyle(`${chevron} svg`, {
  transition: 'transform 200ms cubic-bezier(0.2, 0, 0, 1)',
  '@media': { [reduced]: { transition: 'none' } },
});
globalStyle(`${chevron}[data-collapsed="true"] svg`, {
  transform: 'rotate(-90deg)',
});
