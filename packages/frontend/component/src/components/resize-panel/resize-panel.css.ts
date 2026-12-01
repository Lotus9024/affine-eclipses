import { cssVar } from '@toeverything/theme';
import { createVar, keyframes, style } from '@vanilla-extract/css';
export const panelWidthVar = createVar('panel-width');
export const resizeHandleOffsetVar = createVar('resize-handle-offset');
export const resizeHandleVerticalPadding = createVar(
  'resize-handle-vertical-padding'
);
export const animationTimeout = createVar();

// EclipSes: a docked panel used to animate its margin, so the page beside it
// was laid out again on every frame (11-18ms per frame on a long page on a
// computer, several times that on a phone: visible stutter). Now the page
// takes its new width once, at the start, and only the panel slides
// (transform, done by the compositor).
const fromLeft = keyframes({
  from: { transform: 'translateX(-100%)' },
  to: { transform: 'translateX(0)' },
});
const fromRight = keyframes({
  from: { transform: 'translateX(100%)' },
  to: { transform: 'translateX(0)' },
});
const ease = 'cubic-bezier(0.2, 0, 0, 1)';
const docked = ':not([data-is-floating="true"])';

export const root = style({
  vars: {
    [panelWidthVar]: '256px',
    [resizeHandleOffsetVar]: '0',
  },
  position: 'relative',
  width: panelWidthVar,
  minWidth: panelWidthVar,
  height: '100%',
  zIndex: 4,
  transform: 'translateX(0)',
  maxWidth: '50%',
  selectors: {
    '&[data-open="false"][data-handle-position="right"],&[data-is-floating="true"][data-handle-position="right"]':
      {
        marginLeft: `calc(${panelWidthVar} * -1)`,
      },
    '&[data-open="false"][data-handle-position="left"],&[data-is-floating="true"][data-handle-position="left"]':
      {
        marginRight: `calc(${panelWidthVar} * -1)`,
      },
    '&[data-open="true"][data-handle-position="right"][data-is-floating="true"]':
      {
        transform: `translateX(calc(${panelWidthVar} + 4px))`,
      },
    '&[data-open="true"][data-handle-position="left"][data-is-floating="true"]':
      {
        transform: `translateX(calc(${panelWidthVar} * -1))`,
      },
    // floating panel (hover peek, drawer): slides with transform
    '&[data-enable-animation="true"]': {
      transition: ['transform', 'background']
        .map(p => `${p} ${animationTimeout} ${ease}`)
        .join(', '),
    },
    // docked panel: the margin changes at once, the panel slides in or out
    // over the page (the closed box sits outside the page, hence the start)
    [`&[data-enable-animation="true"]${docked}[data-handle-position="right"][data-transition-state="entering"], &[data-enable-animation="true"]${docked}[data-handle-position="left"][data-transition-state="exiting"]`]:
      { animation: `${fromLeft} ${animationTimeout} ${ease}` },
    [`&[data-enable-animation="true"]${docked}[data-handle-position="right"][data-transition-state="exiting"], &[data-enable-animation="true"]${docked}[data-handle-position="left"][data-transition-state="entering"]`]:
      { animation: `${fromRight} ${animationTimeout} ${ease}` },
    // own layer only while sliding
    '&[data-transition-state="entering"], &[data-transition-state="exiting"]': {
      willChange: 'transform',
    },
    '&[data-transition-state="exited"]': {
      // avoid focus on hidden panel
      visibility: 'hidden',
    },
  },
  '@media': {
    '(prefers-reduced-motion: reduce)': {
      transition: 'none !important',
      animation: 'none !important',
    },
  },
});

export const content = style({
  contain: 'strict',
  width: '100%',
  height: '100%',
});

export const panelContent = style({
  position: 'relative',
  height: '100%',
  overflow: 'auto',
});
export const resizeHandleContainer = style({
  position: 'absolute',
  right: resizeHandleOffsetVar,
  top: resizeHandleVerticalPadding,
  bottom: resizeHandleVerticalPadding,
  width: 8,
  zIndex: '1',
  transform: 'translateX(50%)',
  backgroundColor: 'transparent',
  opacity: 0,
  display: 'flex',
  justifyContent: 'center',
  cursor: 'col-resize',
  '@media': {
    '(max-width: 600px)': {
      // do not allow resizing on small screen
      display: 'none',
    },
  },
  transition: 'opacity 0.15s ease 0.1s',
  selectors: {
    '&[data-resizing="true"], &:hover': {
      opacity: 1,
    },
    '&[data-open="false"]': {
      display: 'none',
    },
    '&[data-open="open"]': {
      display: 'block',
    },
    '&[data-handle-position="left"]': {
      left: resizeHandleOffsetVar,
      right: 'auto',
      transform: 'translateX(-50%)',
    },
  },
});
export const resizerInner = style({
  position: 'absolute',
  height: '100%',
  width: '2px',
  borderRadius: '2px',
  backgroundColor: cssVar('primaryColor'),
  transition: 'all 0.2s ease-in-out',
  transform: 'translateX(0.5px)',
  selectors: {
    [`${resizeHandleContainer}[data-resizing="true"] &`]: {
      width: '4px',
      borderRadius: '4px',
    },
  },
});
