// EclipSes: "Comentários" at the bottom of a pendência / employee page.
import { cssVar } from '@toeverything/theme';
import { cssVarV2 } from '@toeverything/theme/v2';
import { style } from '@vanilla-extract/css';

const secondary = cssVarV2('text/secondary');
const tertiary = cssVarV2('text/tertiary');

export const wrapper = style({
  display: 'flex',
  width: '100%',
  justifyContent: 'center',
});

export const section = style({
  width: '100%',
  maxWidth: cssVar('editorWidth'),
  padding: `0 ${cssVar('editorSidePadding', '24px')}`,
  marginTop: 32,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  // same side margin as the page text on a narrow page (the editor does this)
  '@container': { 'viewport (width <= 640px)': { padding: '0 24px' } },
});

export const header = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  paddingBottom: 8,
  marginBottom: 4,
  borderBottom: `1px solid ${cssVarV2('layer/insideBorder/border')}`,
  fontSize: cssVar('fontSm'),
  fontWeight: 600,
  color: secondary,
});

export const count = style({
  fontWeight: 400,
  color: tertiary,
});

export const headerSpacer = style({ flex: 1 });

export const toggle = style({
  fontSize: cssVar('fontXs'),
  fontWeight: 400,
  color: tertiary,
  cursor: 'pointer',
  background: 'none',
  border: 'none',
  padding: '2px 4px',
  borderRadius: 4,
  ':hover': {
    color: secondary,
    backgroundColor: cssVarV2('layer/background/hoverOverlay'),
  },
});

export const thread = style({
  display: 'flex',
  flexDirection: 'column',
  padding: '6px 0',
  selectors: {
    '&[data-resolved="true"]': { opacity: 0.55 },
  },
});

export const item = style({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  padding: '6px 8px',
  margin: '0 -8px',
  borderRadius: 6,
  ':hover': {
    backgroundColor: cssVarV2('layer/background/hoverOverlay'),
  },
});

export const reply = style({
  marginLeft: 24,
});

export const meta = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minHeight: 24,
});

export const name = style({
  fontSize: cssVar('fontSm'),
  fontWeight: 600,
  color: cssVarV2('text/primary'),
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const time = style({
  fontSize: cssVar('fontXs'),
  color: tertiary,
  whiteSpace: 'nowrap',
});

export const resolvedTag = style({
  fontSize: cssVar('fontXs'),
  color: cssVarV2('status/success'),
  whiteSpace: 'nowrap',
});

export const actions = style({
  marginLeft: 'auto',
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  opacity: 0,
  transition: 'opacity 0.15s',
  selectors: {
    [`${item}:hover &, &[data-open="true"]`]: { opacity: 1 },
  },
  '@media': {
    '(hover: none)': { opacity: 1 },
  },
});

export const textAction = style({
  fontSize: cssVar('fontXs'),
  color: secondary,
  cursor: 'pointer',
  background: 'none',
  border: 'none',
  padding: '2px 6px',
  borderRadius: 4,
  ':hover': {
    color: cssVarV2('text/primary'),
    backgroundColor: cssVarV2('layer/background/hoverOverlay'),
  },
});

export const body = style({
  marginLeft: 32,
  minWidth: 0,
  // EclipSes: o texto do comentário pode ser selecionado e copiado
  userSelect: 'text',
});

export const quote = style({
  marginLeft: 32,
  marginBottom: 2,
  paddingLeft: 8,
  borderLeft: `2px solid ${cssVarV2('layer/insideBorder/primaryBorder')}`,
  fontSize: cssVar('fontXs'),
  color: tertiary,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const input = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: 8,
  padding: '8px 0',
});

export const replyInput = style({
  marginLeft: 24,
});

export const inputEditor = style({
  flex: 1,
  minWidth: 0,
});

export const empty = style({
  fontSize: cssVar('fontSm'),
  color: tertiary,
  padding: '4px 0',
});
