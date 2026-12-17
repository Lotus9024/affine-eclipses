// EclipSes: "Pendências" page panel — tabs, board grouped by Status, cards.
import { cssVarV2 } from '@toeverything/theme/v2';
import { keyframes, style } from '@vanilla-extract/css';

const mobile = 'screen and (max-width: 640px)';
const line = cssVarV2('layer/insideBorder/border');
const secondary = cssVarV2('text/secondary');
const tertiary = cssVarV2('text/tertiary');
const soft = 'color-mix(in srgb, currentColor 5%, transparent)';

const appear = keyframes({
  from: { opacity: 0, transform: 'translateY(4px)' },
  to: { opacity: 1, transform: 'none' },
});

export const container = style({
  display: 'flex',
  width: '100%',
  minWidth: 0,
  justifyContent: 'center',
  contain: 'inline-size',
});

export const root = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  width: '100%',
  minWidth: 0,
  // the board uses the whole editor area, even on a standard-width page
  padding: '4px 48px 8px',
  boxSizing: 'border-box',
  color: cssVarV2('text/primary'),
  fontSize: 14,
  selectors: {
    // Fold / tablet: same side margin as the page text, no empty sides
    'html[data-eclipses-touch="true"] &': { padding: '4px 24px 8px' },
  },
  '@media': { [mobile]: { padding: '4px 16px 8px', gap: 10 } },
});

export const empty = style({
  padding: '6px 0',
  color: tertiary,
  fontSize: 13,
});

// ---- tabs
export const tabs = style({
  display: 'flex',
  gap: 2,
  minWidth: 0,
  overflowX: 'auto',
  scrollbarWidth: 'none',
  borderBottom: `1px solid ${line}`,
  selectors: { '&::-webkit-scrollbar': { display: 'none' } },
});

export const tab = style({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  flexShrink: 0,
  height: 34,
  padding: '0 10px',
  marginBottom: -1,
  border: 'none',
  borderBottom: '2px solid transparent',
  background: 'transparent',
  color: secondary,
  fontSize: 14,
  fontWeight: 500,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  transition: 'color .15s, border-color .15s',
  WebkitTapHighlightColor: 'transparent',
  selectors: {
    '&:hover': { color: cssVarV2('text/primary') },
    '&[data-active="true"]': {
      color: cssVarV2('text/primary'),
      borderBottomColor: cssVarV2('text/primary'),
    },
  },
});

export const tabCount = style({
  minWidth: 18,
  height: 18,
  padding: '0 5px',
  borderRadius: 9,
  background: soft,
  color: secondary,
  fontSize: 11,
  fontWeight: 600,
  lineHeight: '18px',
  textAlign: 'center',
  boxSizing: 'border-box',
});

export const avatar = style({
  width: 18,
  height: 18,
  borderRadius: '50%',
  objectFit: 'cover',
  flexShrink: 0,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: cssVarV2('layer/background/secondary'),
  color: secondary,
  fontSize: 10,
  fontWeight: 600,
  overflow: 'hidden',
});

// ---- board
export const board = style({
  display: 'flex',
  gap: 10,
  minWidth: 0,
  overflowX: 'auto',
  // narrow screens (split screen, folded phone): columns snap while swiping
  scrollSnapType: 'x proximity',
  overscrollBehaviorX: 'contain',
  paddingBottom: 6,
  alignItems: 'flex-start',
  animation: `${appear} .18s cubic-bezier(0.2, 0, 0, 1)`,
  '@media': {
    '(prefers-reduced-motion: reduce)': { animation: 'none' },
  },
});

export const group = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  flex: '1 0 230px',
  maxWidth: 420,
  minWidth: 230,
  padding: 6,
  borderRadius: 10,
  background: soft,
  scrollSnapAlign: 'start',
  transition: 'box-shadow .12s',
  boxSizing: 'border-box',
  selectors: {
    '&[data-over="true"]': {
      boxShadow: `inset 0 0 0 2px ${cssVarV2('button/primary')}`,
    },
  },
  '@media': {
    [mobile]: {
      flexBasis: 'min(280px, calc(100vw - 72px))',
      minWidth: 'min(280px, calc(100vw - 72px))',
    },
  },
});

export const groupHead = style({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '2px 4px 4px',
  fontSize: 12,
  fontWeight: 600,
  color: secondary,
});

export const groupEmpty = style({
  padding: '10px 4px',
  color: tertiary,
  fontSize: 12,
  textAlign: 'center',
});

export const tag = style({
  display: 'inline-flex',
  alignItems: 'center',
  maxWidth: '100%',
  height: 20,
  padding: '0 7px',
  borderRadius: 5,
  fontSize: 11,
  fontWeight: 500,
  lineHeight: '20px',
  color: cssVarV2('text/primary'),
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  boxSizing: 'border-box',
});

// ---- card (same look as AFFiNE's kanban card)
export const card = style({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  minWidth: 0,
  padding: '8px 10px 10px',
  borderRadius: 8,
  border: `0.5px solid ${line}`,
  boxShadow: '0 2px 3px rgba(0, 0, 0, .05)',
  backgroundColor: 'var(--affine-background-kanban-card-color)',
  cursor: 'pointer',
  // no entrance animation per card: the board fades in once (dozens of cards
  // animating at the same time made tab switches stutter)
  transition: 'background-color .1s ease-in-out',
  selectors: {
    '&:hover': {
      backgroundImage:
        'linear-gradient(var(--affine-hover-color), var(--affine-hover-color))',
    },
    '&[data-dragging="true"]': { opacity: 0.5 },
  },
});

export const title = style({
  fontSize: 14,
  fontWeight: 600,
  lineHeight: '20px',
  display: '-webkit-box',
  WebkitLineClamp: 3,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
  wordBreak: 'break-word',
});

export const props = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  minWidth: 0,
});

export const prop = style({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  minWidth: 0,
  minHeight: 22,
  fontSize: 12,
  color: secondary,
});

export const propIcon = style({
  fontSize: 16,
  flexShrink: 0,
  color: cssVarV2('icon/primary'),
  opacity: 0.7,
});

export const propText = style({
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

// actions: a row under the client, always visible (never over the text)
export const ops = style({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  marginTop: 8,
});

export const op = style({
  borderRadius: 4,
  boxShadow: '0 0 4px rgba(66, 65, 73, .14)',
  backgroundColor: 'var(--affine-background-primary-color)',
});

// solid button: it sits over the card text, so it must not be see-through
export const claim = style({
  height: 24,
  padding: '0 8px',
  fontSize: 12,
  fontWeight: 600,
  opacity: 1,
  boxShadow: '0 1px 4px rgba(0, 0, 0, .25)',
});

export const menuPerson = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
});

export const tabIcon = style({ fontSize: 18, flexShrink: 0 });

export const tagIcon = style({
  display: 'inline-flex',
  marginRight: 3,
  fontSize: 12,
  opacity: 0.75,
});

// ---- header (tabs + "Nova pendência")
export const header = style({
  display: 'flex',
  alignItems: 'flex-end',
  gap: 8,
  minWidth: 0,
  borderBottom: `1px solid ${line}`,
});

export const headerTabs = style({
  flex: 1,
  minWidth: 0,
  borderBottom: 'none',
});

export const newButton = style({ flexShrink: 0, marginBottom: 5 });

// ---- select chips of the "Nova pendência" dialog
export const chips = style({ display: 'flex', flexWrap: 'wrap', gap: 6 });

export const chip = style({
  height: 24,
  padding: '0 8px',
  border: '1px solid transparent',
  borderRadius: 4,
  color: cssVarV2('text/primary'),
  fontSize: 13,
  cursor: 'pointer',
  opacity: 0.55,
  transition: 'opacity .15s, border-color .15s',
  selectors: {
    '&:hover': { opacity: 0.85 },
    '&[data-selected="true"]': {
      opacity: 1,
      borderColor: cssVarV2('button/primary'),
    },
  },
});

// EclipSes: "Responsável" at the top of a ticket page
export const topPerson = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  minWidth: 0,
});

export const topEmpty = style({ color: tertiary });

export const headerActions = style({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  flexShrink: 0,
  marginBottom: 5,
});

// EclipSes: settings dialog of the board
export const configList = style({
  display: 'flex',
  flexDirection: 'column',
  maxHeight: 'min(52vh, 520px)',
  overflowY: 'auto',
  border: `1px solid ${line}`,
  borderRadius: 8,
});

export const configRow = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  padding: '8px 10px',
  selectors: {
    '& + &': { borderTop: `1px solid ${line}` },
  },
});

export const configHead = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
});

export const configName = style({
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontWeight: 500,
});

export const configType = style({ color: tertiary, fontSize: 12 });

export const configFlags = style({
  display: 'flex',
  flexWrap: 'wrap',
  gap: 12,
  fontSize: 13,
  color: secondary,
});

export const configFlag = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  cursor: 'pointer',
  selectors: { '&[data-disabled="true"]': { cursor: 'default', opacity: 0.6 } },
});

export const configOptions = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 6,
});

export const configOption = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 2,
  height: 24,
  padding: '0 2px 0 6px',
  borderRadius: 4,
  fontSize: 13,
});

export const configOptionInput = style({
  width: 'auto',
  minWidth: 40,
  maxWidth: 160,
  border: 'none',
  background: 'transparent',
  font: 'inherit',
  color: 'inherit',
  outline: 'none',
});

export const configNew = style({
  display: 'flex',
  gap: 8,
  alignItems: 'center',
});

export const textarea = style({
  width: '100%',
  minHeight: 140,
  padding: '8px 10px',
  border: `1px solid ${line}`,
  borderRadius: 8,
  background: 'transparent',
  color: cssVarV2('text/primary'),
  font: 'inherit',
  fontSize: 14,
  lineHeight: 1.5,
  resize: 'vertical',
  outline: 'none',
  boxSizing: 'border-box',
  selectors: {
    '&:focus': { borderColor: cssVarV2('button/primary') },
  },
});

export const dialogBody = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  maxHeight: 'min(70vh, 720px)',
  overflowY: 'auto',
  paddingRight: 4,
});

export const required = style({ color: cssVarV2('status/error') });
