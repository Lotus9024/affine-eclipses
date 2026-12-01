// EclipSes: the desktop app on a touch screen (Z Fold opened, tablet, phone in
// a wide split screen). Like Notion there: finger-sized rows and buttons, and
// nothing that only appears on mouse hover.
import * as dividerStyles from '@affine/core/modules/app-sidebar/views/category-divider/index.css';
import * as menuItemStyles from '@affine/core/modules/app-sidebar/views/menu-item/index.css';
import { globalStyle } from '@vanilla-extract/css';

import * as treeStyles from '../../desktop/components/navigation-panel/tree/node.css';

const touch = '(hover: none) and (pointer: coarse)';
const on = (selector: string, rules: Parameters<typeof globalStyle>[1]) =>
  globalStyle(selector, { '@media': { [touch]: rules } } as never);

// ---- sidebar rows: 40px tall (Notion tablet ~ 40px, was 30px)
on(`${menuItemStyles.root}`, { minHeight: 40, marginTop: 2 });
on(`${treeStyles.itemRoot}`, { minHeight: 40 });

// ---- sidebar page tree: arrow and icon side by side, both always visible
// (on a mouse the arrow replaces the icon on hover; a finger has no hover)
on(`${treeStyles.toggleIcon}`, {
  position: 'relative',
  width: 46,
  height: 40,
  marginRight: 8,
});
on(`${treeStyles.collapsedIconContainer}`, {
  top: 0,
  bottom: 0,
  left: -4,
  width: 26,
  height: 40,
  borderRadius: 6,
});
on(
  `${treeStyles.itemRoot}[data-collapsible="true"] ${treeStyles.collapsedIconContainer}`,
  {
    opacity: 1,
    pointerEvents: 'initial',
  }
);
on(`${treeStyles.iconContainer}`, {
  top: 0,
  bottom: 0,
  right: 0,
  margin: 'auto 0',
});
on(
  `${treeStyles.itemRoot}[data-collapsible="true"] ${treeStyles.iconContainer}`,
  {
    opacity: 1,
    pointerEvents: 'initial',
  }
);
// the "+" and "…" of a page show on the open page (long press opens the menu
// on any page)
on(`${treeStyles.itemRoot}[data-active="true"] ${treeStyles.postfix}`, {
  opacity: 1,
  pointerEvents: 'initial',
  position: 'initial',
});
on(`${menuItemStyles.root}[data-active="true"] ${menuItemStyles.postfix}`, {
  opacity: 1,
  pointerEvents: 'initial',
});

// ---- section titles (Favoritos, Organizar…): the "+" is always there
on(`${dividerStyles.root}`, { height: 36 });
on(`${dividerStyles.actions}`, { opacity: 1 });

// ---- small icon buttons of the sidebar and the page header: 40px targets
on(
  [
    '[data-testid="app-sidebar"] [data-testid="sidebar-new-page-button"]',
    '[data-testid="app-sidebar"] button[data-size="20"]',
    '[data-testid="switch-page-mode-button"]',
    '[data-testid="switch-edgeless-mode-button"]',
    '[data-testid="pin-button"]',
    '[data-testid="header-info-button"]',
    '[data-testid="header-dropDownButton"]',
    '[data-testid^="app-sidebar-arrow-button"] button',
  ].join(', '),
  { minWidth: 40, minHeight: 40 }
);

// ---- no tap flash on rows (the pressed state is the hover colour)
on(`${treeStyles.itemRoot}, ${menuItemStyles.root}`, {
  WebkitTapHighlightColor: 'transparent',
});
