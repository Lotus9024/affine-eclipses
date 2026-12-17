// EclipSes: default icon of the sub-pages of a page. In the sidebar
// configuration mode a manager picks, in the "⋯" menu of a page, the icon that
// every sub-page created inside it gets from then on (sidebar "+", "Adicionar
// página vinculada", "/" New Doc, "@" create, "[[name]]", "create linked doc").
// Saved in `docProperties.eclipsesChildIcon` (JSON of the IconData that the
// explorerIcon table stores), synced to everyone; the MCP tool set_child_icon
// writes the same field. Existing sub-pages keep their icons.
import {
  type IconData,
  IconPicker,
  IconRenderer,
  IconType,
  MenuItem,
  MenuSub,
} from '@affine/component';
import {
  type DocProperties,
  WorkspaceDBService,
} from '@affine/core/modules/db';
import { WorkspaceService } from '@affine/core/modules/workspace';
import { onSubpageCreated } from '@blocksuite/affine/shared/utils';
import { DeleteIcon, PageIcon } from '@blocksuite/icons/rc';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import { useCallback, useEffect, useMemo } from 'react';

import { useViewer } from '../employees/use-employees';
import { sidebarEditMode$ } from './dividers';

type Db = WorkspaceDBService['db'];

/** the saved default sub-page icon (null when none or unreadable) */
export const parseChildIcon = (raw: string | null | undefined) => {
  if (!raw) return null;
  try {
    const icon = JSON.parse(raw) as IconData | null;
    if (!icon || typeof icon !== 'object') return null;
    if (icon.type === IconType.Emoji && icon.unicode) return icon;
    if (icon.type === IconType.AffineIcon && icon.name) return icon;
    if (icon.type === IconType.Image && icon.url) return icon;
    return null;
  } catch {
    return null;
  }
};

/** writes (or removes, with null) the default sub-page icon of a page */
export const saveChildIcon = (db: Db, docId: string, icon: IconData | null) => {
  // a blob icon can't be saved as JSON; the picker gives data URLs (Image)
  const value =
    icon && icon.type !== IconType.Blob ? JSON.stringify(icon) : null;
  if (db.docProperties.get(docId)) {
    db.docProperties.update(docId, {
      eclipsesChildIcon: value as unknown as string,
    });
  } else if (value) {
    db.docProperties.create({ id: docId, eclipsesChildIcon: value });
  }
};

/**
 * gives a just-created sub-page the default icon of its parent page; a page
 * that already has an icon keeps it
 */
export const applyChildIcon = (db: Db, parentId: string, childId: string) => {
  if (!parentId || !childId || parentId === childId) return;
  const icon = parseChildIcon(
    db.docProperties.get(parentId)?.eclipsesChildIcon
  );
  if (!icon) return;
  const key = `doc:${childId}`;
  if (db.explorerIcon.get(key)) return;
  db.explorerIcon.create({ id: key, icon });
};

/** the default sub-page icon of a page, live, and its setter */
export const useChildIcon = (docId: string | null | undefined) => {
  const dbService = useService(WorkspaceDBService);
  const props = useLiveData(
    useMemo(
      () =>
        docId
          ? LiveData.from(dbService.db.docProperties.get$(docId), null)
          : null,
      [dbService, docId]
    )
  ) as DocProperties | null;
  const raw = props?.eclipsesChildIcon;
  const icon = useMemo(() => parseChildIcon(raw), [raw]);
  const setIcon = useCallback(
    (next: IconData | null) => {
      if (docId) saveChildIcon(dbService.db, docId, next);
    },
    [dbService, docId]
  );
  return { icon, setIcon };
};

/**
 * "Ícone das subpáginas" in the "⋯" menu of a page: only in the sidebar
 * configuration mode and only for managers
 */
export const ChildIconMenuItem = ({ docId }: { docId: string }) => {
  const editing = useLiveData(sidebarEditMode$);
  const { isManager } = useViewer();
  const { icon, setIcon } = useChildIcon(docId);

  const handleSelect = useCallback(
    (data?: IconData) => setIcon(data ?? null),
    [setIcon]
  );

  if (!editing || !isManager) return null;
  return (
    <MenuSub
      triggerOptions={{
        prefixIcon: icon ? <IconRenderer data={icon} /> : <PageIcon />,
        'data-testid': 'eclipses-child-icon-menu',
      }}
      subContentOptions={{ sideOffset: 8 }}
      items={
        <>
          <div
            onWheel={e => e.stopPropagation()}
            onKeyDown={e => e.stopPropagation()}
          >
            <IconPicker onSelect={handleSelect} />
          </div>
          {icon ? (
            <MenuItem
              type="danger"
              prefixIcon={<DeleteIcon />}
              onClick={() => setIcon(null)}
              data-testid="eclipses-child-icon-remove"
            >
              Remover ícone padrão
            </MenuItem>
          ) : null}
        </>
      }
    >
      {icon ? 'Ícone das subpáginas (definido)' : 'Ícone das subpáginas'}
    </MenuSub>
  );
};

/**
 * listens to pages created from inside another page in the editor (blocksuite)
 * and gives them the parent's default sub-page icon
 */
export const SubpageIconBridge = () => {
  const dbService = useService(WorkspaceDBService);
  const workspaceId = useService(WorkspaceService).workspace.id;
  useEffect(
    () =>
      onSubpageCreated((wsId, parentId, docId) => {
        if (wsId !== workspaceId) return;
        applyChildIcon(dbService.db, parentId, docId);
      }),
    [dbService, workspaceId]
  );
  return null;
};
