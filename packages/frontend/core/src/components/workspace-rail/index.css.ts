import { cssVar } from '@toeverything/theme';
import { keyframes, style } from '@vanilla-extract/css';

const pulse = keyframes({
  '0%, 100%': { opacity: 1 },
  '50%': { opacity: 0.45 },
});

export const rail = style({
  width: 56,
  flexShrink: 0,
  height: '100%',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 10,
  padding: '12px 0',
  overflowY: 'auto',
  overflowX: 'hidden',
  scrollbarWidth: 'none',
  backgroundColor: cssVar('backgroundPrimaryColor'),
  borderRight: `0.5px solid ${cssVar('borderColor')}`,
  '@media': {
    print: {
      display: 'none',
    },
  },
});

export const item = style({
  all: 'unset',
  boxSizing: 'border-box',
  position: 'relative',
  width: 44,
  height: 44,
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 12,
  cursor: 'pointer',
  transition: 'background-color 0.15s, box-shadow 0.15s',
  selectors: {
    '&:hover': {
      backgroundColor: cssVar('hoverColor'),
    },
    '&:focus-visible': {
      boxShadow: `0 0 0 2px ${cssVar('primaryColor')}`,
    },
    '&[data-active="true"]': {
      boxShadow: `0 0 0 2px ${cssVar('primaryColor')}`,
    },
    '&[data-pending="true"]': {
      boxShadow: `0 0 0 2px ${cssVar('primaryColor')}`,
      animation: `${pulse} 0.9s ease-in-out infinite`,
    },
  },
});

export const content = style({
  display: 'flex',
  flexFlow: 'row',
  flex: 1,
  minWidth: 0,
  height: '100%',
  position: 'relative',
});
