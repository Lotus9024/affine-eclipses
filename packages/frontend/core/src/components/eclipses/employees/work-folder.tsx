// EclipSes: the work folder ("zona de trabalho") of a Funcionários or
// Pendências page — the top sidebar folder where the page is linked; its name
// is the brand (useSidebarPlace, and brand_access_sync on the server). The
// panels show it to managers with a picker: choosing a folder links the page
// inside it and removes its links from the other top folders, so the model
// stays "the sidebar decides the brand".
import { Button, Menu, MenuItem, useConfirmModal } from '@affine/component';
import { WorkspaceDBService } from '@affine/core/modules/db';
import { DoneIcon, FolderIcon } from '@blocksuite/icons/rc';
import {
  generateFractionalIndexingKeyBetween,
  LiveData,
  useLiveData,
  useService,
} from '@toeverything/infra';
import { useCallback, useMemo } from 'react';

import { useViewer } from './use-employees';
import * as styles from './work-folder.css';

type FolderRow = {
  id: string;
  parentId?: string | null;
  type: string;
  data: string;
  index: string;
};

// EclipSes: top folders shared by every member, not a brand (keep in sync
// with OPEN_FOLDERS in the server's brand-access.ts)
const SHARED_TOP_FOLDERS = new Set(['geral']);

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

const topFolderOf = (byId: Map<string, FolderRow>, node: FolderRow) => {
  let top: FolderRow | undefined;
  let current = node.parentId ? byId.get(node.parentId) : undefined;
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    if (current.type === 'folder') top = current;
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  // only a real top folder (a broken chain has no brand)
  return top && !top.parentId ? top : undefined;
};

/** The work folder of a page (live) and the action that moves the page */
export const useWorkFolder = (docId: string) => {
  const dbService = useService(WorkspaceDBService);
  const rows = useLiveData(
    useMemo(
      () =>
        LiveData.from(
          dbService.db.folders.find$() as Parameters<typeof LiveData.from>[0],
          [] as FolderRow[]
        ),
      [dbService]
    )
  ) as FolderRow[] | null;

  const state = useMemo(() => {
    const list = (rows ?? []).filter(Boolean);
    const byId = new Map(list.map(row => [row.id, row]));
    const topFolders = list
      .filter(
        row =>
          row.type === 'folder' &&
          !row.parentId &&
          !!row.data &&
          !SHARED_TOP_FOLDERS.has(normalize(row.data))
      )
      .sort((a, b) => (a.index > b.index ? 1 : a.index < b.index ? -1 : 0));
    // the first link decides, like useSidebarPlace
    const link = list.find(row => row.type === 'doc' && row.data === docId);
    const folder = link ? topFolderOf(byId, link) : undefined;
    return { topFolders, folder, brand: folder?.data };
  }, [docId, rows]);

  /** links the page inside `folderId` and drops its other top folders */
  const moveTo = useCallback(
    (folderId: string) => {
      const folders = dbService.db.folders;
      const all = folders.find() as FolderRow[];
      const byId = new Map(all.map(row => [row.id, row]));
      const target = byId.get(folderId);
      if (!target || target.type !== 'folder' || target.parentId) return;
      const links = all.filter(row => row.type === 'doc' && row.data === docId);
      const inside = links.filter(
        link => topFolderOf(byId, link)?.id === folderId
      );
      if (!inside.length) {
        const last = all
          .filter(row => row.parentId === folderId)
          .map(row => row.index)
          .sort()
          .at(-1);
        folders.create({
          parentId: folderId,
          type: 'doc',
          data: docId,
          index: generateFractionalIndexingKeyBetween(last ?? null, null),
        });
      }
      for (const link of links) {
        if (topFolderOf(byId, link)?.id !== folderId) folders.delete(link.id);
      }
    },
    [dbService, docId]
  );

  return { ...state, moveTo };
};

/**
 * "Pasta de trabalho: <nome>" with the folder picker (managers only).
 * `onMoved(brand)` runs after the page moves (e.g. the Funcionários page gives
 * its employees the new brand); `movedNote` adds to the confirmation text.
 */
export const WorkFolderPicker = ({
  docId,
  onMoved,
  movedNote,
}: {
  docId: string;
  onMoved?: (brand: string) => void;
  movedNote?: string;
}) => {
  const { isManager } = useViewer();
  const { topFolders, folder, moveTo } = useWorkFolder(docId);
  const { openConfirmModal } = useConfirmModal();

  const choose = useCallback(
    (target: { id: string; data: string }) => {
      if (target.id === folder?.id) return;
      openConfirmModal({
        title: `Mover esta página para a pasta ${target.data}?`,
        description: `Os funcionários de ${target.data} passam a ver esta página.${
          movedNote ? ` ${movedNote}` : ''
        }`,
        confirmText: 'Mover',
        cancelText: 'Cancelar',
        onConfirm: () => {
          moveTo(target.id);
          onMoved?.(target.data);
        },
      });
    },
    [folder?.id, movedNote, moveTo, onMoved, openConfirmModal]
  );

  if (!isManager) return null;

  const items = topFolders.length ? (
    topFolders.map(row => (
      <MenuItem
        key={row.id}
        prefixIcon={row.id === folder?.id ? <DoneIcon /> : <FolderIcon />}
        onSelect={() => choose(row)}
      >
        {row.data}
      </MenuItem>
    ))
  ) : (
    <MenuItem disabled>Nenhuma pasta na barra lateral</MenuItem>
  );

  return (
    <div className={styles.bar} data-eclipses-work-folder>
      <FolderIcon className={styles.icon} />
      {folder ? (
        <span>Pasta de trabalho:</span>
      ) : (
        <span className={styles.warning}>
          Escolha a pasta de trabalho desta página
        </span>
      )}
      <Menu contentOptions={{ align: 'start' }} items={items}>
        <Button size="default">
          {folder ? folder.data : 'Escolher pasta'}
        </Button>
      </Menu>
    </div>
  );
};
