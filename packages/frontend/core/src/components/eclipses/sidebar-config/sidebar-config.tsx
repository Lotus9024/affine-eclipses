// EclipSes: sidebar configuration mode (Others > Sidebar). Managers open it to
// delete folders and pages from the sidebar and to add, move and delete the
// lines between the top-level folders.
import { Button, IconButton, notify, useConfirmModal } from '@affine/component';
import { MenuItem } from '@affine/core/modules/app-sidebar/views';
import { WorkspaceDBService } from '@affine/core/modules/db';
import { DocDisplayMetaService } from '@affine/core/modules/doc-display-meta';
import type { FolderNode } from '@affine/core/modules/organize';
import {
  ArrowDownSmallIcon,
  ArrowUpSmallIcon,
  DeleteIcon,
  PlusIcon,
  SidebarIcon,
} from '@blocksuite/icons/rc';
import { useLiveData, useService } from '@toeverything/infra';
import { type MouseEvent, type ReactNode, useCallback, useMemo } from 'react';

import { useViewer } from '../employees/use-employees';
import { sidebarEditMode$ } from './dividers';
import { SidebarEditActionContext } from './edit-context';
import * as styles from './sidebar-config.css';

/** "Sidebar" item of the Others section (managers only) */
export const SidebarConfigButton = () => {
  const { isManager } = useViewer();
  const editing = useLiveData(sidebarEditMode$);
  if (!isManager) return null;
  return (
    <MenuItem
      data-testid="eclipses-sidebar-config-button"
      icon={<SidebarIcon />}
      active={editing}
      onClick={() => sidebarEditMode$.next(!editing)}
    >
      <span>Sidebar</span>
    </MenuItem>
  );
};

/** bar at the top of the folders while configuring */
export const SidebarEditBar = () => (
  <div className={styles.editBar} data-testid="eclipses-sidebar-edit-bar">
    <span className={styles.editBarText}>
      Configurando a barra lateral: apague pastas e páginas e organize as
      divisórias.
    </span>
    <Button
      variant="primary"
      size="default"
      onClick={() => sidebarEditMode$.next(false)}
      data-testid="eclipses-sidebar-edit-done"
    >
      Concluir
    </Button>
  </div>
);

/** "+" below all folders: a new divider at the end */
export const SidebarAddDivider = ({ onAdd }: { onAdd: () => void }) => (
  <button
    type="button"
    className={styles.addDivider}
    onClick={onAdd}
    data-testid="eclipses-sidebar-add-divider"
  >
    <PlusIcon />
    Nova divisória
  </button>
);

/** a divider of the top level; with its buttons while configuring */
export const SidebarDivider = ({
  editing,
  canUp,
  canDown,
  onMove,
  onDelete,
}: {
  editing: boolean;
  canUp?: boolean;
  canDown?: boolean;
  onMove?: (direction: 'up' | 'down') => void;
  onDelete?: () => void;
}) => {
  if (!editing) {
    return <div className={styles.divider} role="presentation" />;
  }
  return (
    <div className={styles.dividerRow} data-testid="eclipses-sidebar-divider">
      <div className={styles.dividerLine} role="presentation" />
      <IconButton
        size="16"
        disabled={!canUp}
        tooltip="Subir divisória"
        onClick={() => onMove?.('up')}
      >
        <ArrowUpSmallIcon />
      </IconButton>
      <IconButton
        size="16"
        disabled={!canDown}
        tooltip="Descer divisória"
        onClick={() => onMove?.('down')}
      >
        <ArrowDownSmallIcon />
      </IconButton>
      <IconButton
        size="16"
        className={styles.rowDelete}
        tooltip="Excluir divisória"
        onClick={onDelete}
      >
        <DeleteIcon />
      </IconButton>
    </div>
  );
};

/** counts what is inside a folder (sub-folders and links, at any depth) */
const countInside = (
  rows: { id: string; parentId?: string | null }[],
  folderId: string
) => {
  let count = 0;
  const stack = [folderId];
  const seen = new Set<string>();
  while (stack.length) {
    const current = stack.pop();
    if (current === undefined) break;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const row of rows) {
      if (row.parentId === current) {
        count++;
        stack.push(row.id);
      }
    }
  }
  return count;
};

/** delete button of a folder or of a link in the sidebar tree (in the mode) */
export const SidebarNodeDeleteButton = ({ node }: { node: FolderNode }) => {
  const editing = useLiveData(sidebarEditMode$);
  const type = useLiveData(node.type$);
  const data = useLiveData(node.data$);
  const db = useService(WorkspaceDBService).db;
  const docDisplayMeta = useService(DocDisplayMetaService);
  const docTitle = useLiveData(
    useMemo(
      () => (type === 'doc' && data ? docDisplayMeta.title$(data) : null),
      [data, docDisplayMeta, type]
    )
  );
  const { openConfirmModal } = useConfirmModal();

  const handleClick = useCallback(
    (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!node.id) return;
      if (type === 'folder') {
        const name = data || 'sem nome';
        const inside = countInside(db.folders.find(), node.id);
        openConfirmModal({
          title: `Excluir a pasta "${name}"?`,
          description:
            inside === 0
              ? 'A pasta está vazia e sai da barra lateral.'
              : `Ela tem ${inside} ${inside === 1 ? 'item' : 'itens'} dentro (pastas e links de páginas), que saem da barra lateral junto. As páginas em si não são apagadas.`,
          confirmText: 'Excluir',
          cancelText: 'Cancelar',
          confirmButtonOptions: { variant: 'error' },
          onConfirm: () => {
            node.delete();
            notify.success({ title: `Pasta "${name}" excluída` });
          },
        });
        return;
      }
      const parent = node.info$.value?.parentId;
      const parentName = parent ? db.folders.get(parent)?.data : undefined;
      const what =
        type === 'doc'
          ? `a página "${docTitle || 'sem título'}"`
          : type === 'tag'
            ? 'a etiqueta'
            : 'a coleção';
      openConfirmModal({
        title: `Tirar ${what} da pasta?`,
        description: `Só o link sai da pasta${parentName ? ` "${parentName}"` : ''}; ${type === 'doc' ? 'a página não é apagada' : 'nada é apagado'}.`,
        confirmText: 'Tirar da pasta',
        cancelText: 'Cancelar',
        confirmButtonOptions: { variant: 'error' },
        onConfirm: () => node.delete(),
      });
    },
    [data, db, docTitle, node, openConfirmModal, type]
  );

  if (!editing || !type) return null;
  return (
    <IconButton
      size="16"
      className={styles.rowDelete}
      tooltip={type === 'folder' ? 'Excluir pasta' : 'Tirar da pasta'}
      onClick={handleClick}
      data-testid="eclipses-sidebar-node-delete"
    >
      <DeleteIcon />
    </IconButton>
  );
};

/** gives the tree row of `node` its delete button for the mode */
export const SidebarEditActionProvider = ({
  node,
  children,
}: {
  node: FolderNode;
  children: ReactNode;
}) => {
  const value = useMemo(() => <SidebarNodeDeleteButton node={node} />, [node]);
  return (
    <SidebarEditActionContext.Provider value={value}>
      {children}
    </SidebarEditActionContext.Provider>
  );
};
