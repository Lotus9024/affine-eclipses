import { cssVarV2 } from '@toeverything/theme/v2';
import { globalStyle, style } from '@vanilla-extract/css';

// EclipSes: Notion-like page cover above the icon and the title.

export const cover = style({
  position: 'relative',
  width: '100%',
  height: 220,
  marginBottom: 12,
  overflow: 'hidden',
  flexShrink: 0,
  backgroundColor: cssVarV2.layer.background.secondary,
  '@media': {
    '(max-width: 640px)': {
      height: 150,
    },
  },
});

export const coverImage = style({
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  display: 'block',
  userSelect: 'none',
  pointerEvents: 'none',
});

export const coverActions = style({
  position: 'absolute',
  right: 16,
  bottom: 12,
  display: 'flex',
  gap: 6,
  opacity: 0,
  transition: 'opacity 0.15s',
  selectors: {
    [`${cover}:hover &, ${cover}:focus-within &`]: {
      opacity: 1,
    },
    // keep the buttons while the library picker is open
    '&:has([data-open="true"])': {
      opacity: 1,
    },
  },
  '@media': {
    '(hover: none)': {
      opacity: 1,
    },
  },
});

export const coverButton = style({
  all: 'unset',
  cursor: 'pointer',
  padding: '4px 10px',
  borderRadius: 6,
  fontSize: 12,
  fontWeight: 500,
  color: cssVarV2.text.primary,
  backgroundColor: cssVarV2.layer.background.primary,
  boxShadow: '0 1px 4px rgba(0, 0, 0, 0.25)',
  selectors: {
    '&:hover': {
      backgroundColor: cssVarV2.layer.background.hoverOverlay,
    },
    '&:focus-visible': {
      outline: `2px solid ${cssVarV2.button.primary}`,
    },
  },
});

export const addCoverRow = style({
  boxSizing: 'border-box',
  width: '100%',
  maxWidth: 'var(--affine-editor-width)',
  marginLeft: 'auto',
  marginRight: 'auto',
  paddingLeft: 'var(--affine-editor-side-padding, 24px)',
  paddingRight: 'var(--affine-editor-side-padding, 24px)',
  paddingTop: 12,
  display: 'flex',
  flexWrap: 'wrap',
  gap: 4,
  '@media': {
    '(max-width: 640px)': {
      paddingLeft: 24,
      paddingRight: 24,
    },
  },
});

export const addCoverButton = style({
  all: 'unset',
  cursor: 'pointer',
  padding: '4px 6px',
  borderRadius: 4,
  fontSize: 12,
  color: cssVarV2.text.secondary,
  opacity: 0,
  transition: 'opacity 0.15s',
  selectors: {
    '&:hover': {
      backgroundColor: cssVarV2.layer.background.hoverOverlay,
    },
    '&:focus-visible': {
      opacity: 1,
      outline: `2px solid ${cssVarV2.button.primary}`,
    },
    '&[data-open="true"]': {
      opacity: 1,
    },
  },
  '@media': {
    '(hover: none)': {
      opacity: 1,
    },
  },
});

// the button shows while hovering the top of the page
globalStyle(`${addCoverRow}:hover ${addCoverButton}`, {
  opacity: 1,
});
globalStyle(`.doc-icon-container:hover ~ * ${addCoverButton}`, {
  opacity: 1,
});

// with a cover, the page icon overlaps its bottom edge, like in Notion
globalStyle(`${cover} + .doc-icon-container[data-has-icon="true"]`, {
  marginTop: -54,
  position: 'relative',
  zIndex: 1,
});

// library picker ("Da biblioteca")
export const picker = style({
  width: 360,
  maxWidth: 'calc(100vw - 32px)',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
});

export const pickerSearch = style({
  boxSizing: 'border-box',
  width: '100%',
  height: 32,
  padding: '0 10px',
  borderRadius: 6,
  border: `1px solid ${cssVarV2.layer.insideBorder.border}`,
  backgroundColor: cssVarV2.layer.background.primary,
  color: cssVarV2.text.primary,
  fontSize: 14,
  outline: 'none',
  selectors: {
    '&:focus': {
      borderColor: cssVarV2.button.primary,
    },
  },
});

export const pickerGrid = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(3, 1fr)',
  gap: 6,
  maxHeight: 300,
  overflowY: 'auto',
  WebkitOverflowScrolling: 'touch',
  '@media': {
    '(max-width: 640px)': {
      gridTemplateColumns: 'repeat(2, 1fr)',
      maxHeight: '50vh',
    },
  },
});

export const pickerEmpty = style({
  padding: '16px 8px',
  textAlign: 'center',
  fontSize: 13,
  color: cssVarV2.text.secondary,
});

export const thumb = style({
  all: 'unset',
  boxSizing: 'border-box',
  cursor: 'pointer',
  aspectRatio: '16 / 10',
  borderRadius: 6,
  overflow: 'hidden',
  backgroundColor: cssVarV2.layer.background.secondary,
  border: '2px solid transparent',
  selectors: {
    '&:hover': {
      borderColor: cssVarV2.layer.insideBorder.border,
    },
    '&:focus-visible': {
      borderColor: cssVarV2.button.primary,
    },
    '&[data-active="true"]': {
      borderColor: cssVarV2.button.primary,
    },
  },
});

export const thumbImage = style({
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  display: 'block',
  pointerEvents: 'none',
  userSelect: 'none',
});

export const thumbPlaceholder = style({
  display: 'block',
  width: '100%',
  height: '100%',
});
