// EclipSes: painel "Contabilidade" (cards de saldo, notas e transações).
import { cssVar } from '@toeverything/theme';
import { cssVarV2 } from '@toeverything/theme/v2';
import { style } from '@vanilla-extract/css';

const border = cssVarV2('layer/insideBorder/border');
const soft = 'color-mix(in srgb, currentColor 9%, transparent)';

// Mesmo recuo lateral do título e do texto da página, para tudo começar na mesma linha.
export const root = style({
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  boxSizing: 'border-box',
  padding: `0 ${cssVar('editorSidePadding', '24px')} 40px`,
  color: cssVarV2('text/primary'),
  fontSize: 14,
});

// Cada bloco (Saldos, Notas fiscais, Transações) separado por uma linha divisória.
export const section = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  padding: '24px 0',
  borderTop: `1px solid ${border}`,
  selectors: {
    '&[data-first="true"]': { paddingTop: 16 },
  },
});

export const notice = style({
  padding: '16px 18px',
  borderRadius: 10,
  border: `1px solid ${border}`,
  color: cssVarV2('text/secondary'),
});

export const header = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
});

export const sectionTitle = style({
  fontSize: 15,
  fontWeight: 600,
  lineHeight: '24px',
  margin: 0,
});

export const muted = style({
  fontSize: 12,
  color: cssVarV2('text/secondary'),
});

export const actions = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
});

export const cards = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
  gap: 1,
  overflow: 'hidden',
  borderRadius: 8,
  border: `1px solid ${border}`,
  background: border,
  '@media': {
    'screen and (max-width: 1000px)': {
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    },
    'screen and (max-width: 520px)': {
      gridTemplateColumns: 'minmax(0, 1fr)',
    },
  },
});

// Empresas fora da conta AbacatePay compartilhada: cartões soltos, abaixo da grade dos totais.
export const separateCards = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
  gap: 12,
  '@media': {
    'screen and (max-width: 1000px)': {
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    },
    'screen and (max-width: 520px)': {
      gridTemplateColumns: 'minmax(0, 1fr)',
    },
  },
});

export const card = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  minWidth: 0,
  padding: '14px 16px',
  background: cssVarV2('layer/background/primary'),
  selectors: {
    '&[data-total="true"]': {
      background: cssVarV2('layer/background/secondary'),
    },
    // com uma quarta empresa na grade, o total ocupa a linha de baixo inteira
    '&[data-wide="true"]': { gridColumn: '1 / -1' },
    '&[data-separate="true"]': {
      borderRadius: 8,
      border: `1px solid ${border}`,
    },
  },
});

export const cardCaption = style({
  fontSize: 11,
  color: cssVarV2('text/tertiary'),
  paddingBottom: 8,
  marginBottom: 4,
  borderBottom: `1px solid ${soft}`,
});

export const cardLabel = style({
  fontSize: 12,
  fontWeight: 500,
  color: cssVarV2('text/secondary'),
});

export const cardValue = style({
  fontSize: 22,
  fontWeight: 600,
  lineHeight: '28px',
  fontVariantNumeric: 'tabular-nums',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const cardLine = style({
  display: 'flex',
  justifyContent: 'space-between',
  gap: 8,
  fontSize: 12,
  color: cssVarV2('text/secondary'),
  fontVariantNumeric: 'tabular-nums',
});

export const negative = style({ color: cssVarV2('status/error') });
export const error = style({ fontSize: 12, color: cssVarV2('status/error') });

export const filters = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
});

export const filter = style({
  minWidth: 150,
  maxWidth: 220,
});

export const filterMenu = style({
  maxHeight: 320,
  overflowY: 'auto',
});

export const tableWrap = style({
  width: '100%',
  overflowX: 'auto',
  borderRadius: 8,
  border: `1px solid ${border}`,
});

export const table = style({
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 13,
});

export const th = style({
  textAlign: 'left',
  fontWeight: 500,
  fontSize: 12,
  color: cssVarV2('text/secondary'),
  padding: '9px 12px',
  borderBottom: `1px solid ${border}`,
  background: cssVarV2('layer/background/secondary'),
  whiteSpace: 'nowrap',
  selectors: { '&[data-num="true"]': { textAlign: 'right' } },
});

export const td = style({
  padding: '8px 12px',
  borderBottom: `1px solid ${soft}`,
  whiteSpace: 'nowrap',
  maxWidth: 320,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  verticalAlign: 'middle',
  selectors: {
    '&[data-num="true"]': {
      textAlign: 'right',
      fontVariantNumeric: 'tabular-nums',
    },
    'tr:last-child > &': { borderBottom: 'none' },
  },
});

export const row = style({
  ':hover': { background: cssVarV2('layer/background/hoverOverlay') },
});

export const badge = style({
  display: 'inline-flex',
  alignItems: 'center',
  height: 20,
  padding: '0 7px',
  borderRadius: 5,
  fontSize: 11,
  fontWeight: 600,
  color: cssVarV2('text/secondary'),
  background: cssVarV2('layer/background/secondary'),
  selectors: {
    '&[data-tone="ok"]': {
      color: cssVarV2('status/success'),
      background: `color-mix(in srgb, ${cssVarV2('status/success')} 14%, transparent)`,
    },
    '&[data-tone="bad"]': {
      color: cssVarV2('status/error'),
      background: `color-mix(in srgb, ${cssVarV2('status/error')} 14%, transparent)`,
    },
    '&[data-tone="info"]': {
      color: cssVarV2('button/primary'),
      background: `color-mix(in srgb, ${cssVarV2('button/primary')} 14%, transparent)`,
    },
  },
});

export const linkButton = style({
  border: 'none',
  background: 'transparent',
  padding: '2px 4px',
  color: cssVarV2('button/primary'),
  font: 'inherit',
  fontSize: 12,
  cursor: 'pointer',
  ':disabled': { color: cssVarV2('text/disable'), cursor: 'default' },
});

export const empty = style({
  padding: '18px 10px',
  textAlign: 'center',
  color: cssVarV2('text/secondary'),
});

export const more = style({
  display: 'flex',
  justifyContent: 'center',
  paddingTop: 10,
});

// ---------------------------------------------------------------- diálogo

export const dialog = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  paddingTop: 6,
});

export const summary = style({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto auto',
  gap: '6px 16px',
  fontSize: 13,
  fontVariantNumeric: 'tabular-nums',
});

export const summaryTotal = style({
  fontWeight: 600,
  paddingTop: 6,
  borderTop: `1px solid ${soft}`,
});

export const progress = style({
  height: 6,
  borderRadius: 3,
  background: cssVarV2('layer/background/secondary'),
  overflow: 'hidden',
});

export const progressBar = style({
  height: '100%',
  background: cssVarV2('button/primary'),
  transition: 'width 0.3s ease',
});

export const dialogActions = style({
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  flexWrap: 'wrap',
});
