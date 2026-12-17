// EclipSes: sidebar configuration (Others > Sidebar). The lines between the
// top-level folders are stored in `db.folders` as rows of type "divider" at
// the top level, ordered with the folders by `index`. Until the first change
// they are automatic (one before every folder but the first); the first change
// stores them where they are and writes the marker row, and from then on only
// the stored ones are drawn. The root folder node ignores rows that are not
// folders, so other clients and the server tools are not affected.
import { WorkspaceDBService } from '@affine/core/modules/db';
import {
  generateFractionalIndexingKeyBetween,
  LiveData,
  useLiveData,
  useService,
} from '@toeverything/infra';
import { useCallback, useMemo } from 'react';

export const DIVIDER_TYPE = 'divider';
export const LAYOUT_TYPE = 'sidebar-layout';
/** marker row: dividers were stored, automatic ones are no longer drawn */
export const LAYOUT_MARKER_ID = 'eclipses-sidebar-layout';

/** global: the sidebar configuration mode is open */
export const sidebarEditMode$ = new LiveData(false);

/** id of the automatic divider right after a folder (also its stored id) */
const autoDividerId = (folderId: string) => `eclipses-divider-${folderId}`;

export type TopFolder = { id: string; index: string; hidden?: boolean };
export type TopItem =
  | { kind: 'folder'; id: string; index: string; hidden?: boolean }
  | { kind: 'divider'; id: string; index: string };

type Row = {
  id: string;
  parentId?: string | null;
  type: string;
  data: string;
  index: string;
};

const byIndex = (a: { index: string }, b: { index: string }) =>
  a.index > b.index ? 1 : a.index < b.index ? -1 : 0;

const keyBetween = (before: string | null, after: string | null) => {
  try {
    return generateFractionalIndexingKeyBetween(before || null, after || null);
  } catch {
    return null; // equal or unordered neighbors
  }
};

/** folders and dividers of the top level, in order */
export const buildTopItems = (
  folders: TopFolder[],
  dividers: Row[],
  stored: boolean
): TopItem[] => {
  if (!stored) {
    const items: TopItem[] = [];
    folders.forEach((folder, i) => {
      if (i > 0) {
        const prev = folders[i - 1];
        items.push({
          kind: 'divider',
          id: autoDividerId(prev.id),
          index: keyBetween(prev.index, folder.index) ?? prev.index,
        });
      }
      items.push({ kind: 'folder', ...folder });
    });
    return items;
  }
  return [
    ...folders.map(folder => ({ kind: 'folder' as const, ...folder })),
    ...dividers
      .filter(row => !row.parentId)
      .map(row => ({
        kind: 'divider' as const,
        id: row.id,
        index: row.index,
      })),
  ].sort(byIndex);
};

/** what is drawn outside the mode: no line first or twice in a row */
export const visibleTopItems = (items: TopItem[]): TopItem[] => {
  const out: TopItem[] = [];
  for (const item of items) {
    if (item.kind === 'folder') {
      if (!item.hidden) out.push(item);
      continue;
    }
    const last = out.at(-1);
    if (!last || last.kind === 'divider') continue;
    out.push(item);
  }
  return out;
};

export const useSidebarDividers = (folders: TopFolder[]) => {
  const db = useService(WorkspaceDBService).db;
  const dividers = useLiveData(
    useMemo(
      () =>
        LiveData.from(
          db.folders.find$({ type: DIVIDER_TYPE }) as unknown as Parameters<
            typeof LiveData.from<Row[]>
          >[0],
          [] as Row[]
        ),
      [db]
    )
  );
  const marker = useLiveData(
    useMemo(() => LiveData.from(db.folders.get$(LAYOUT_MARKER_ID), null), [db])
  );
  const stored = !!marker;
  const items = useMemo(
    () => buildTopItems(folders, dividers ?? [], stored),
    [dividers, folders, stored]
  );

  /** stores the automatic dividers (first change) and returns the items */
  const ensureStored = useCallback((): TopItem[] => {
    if (!db.folders.get(LAYOUT_MARKER_ID)) {
      for (const item of buildTopItems(folders, [], false)) {
        if (item.kind !== 'divider' || db.folders.get(item.id)) continue;
        db.folders.create({
          id: item.id,
          parentId: null,
          type: DIVIDER_TYPE,
          data: '',
          index: item.index,
        } as Parameters<typeof db.folders.create>[0]);
      }
      db.folders.create({
        id: LAYOUT_MARKER_ID,
        parentId: null,
        type: LAYOUT_TYPE,
        data: 'dividers',
        index: '',
      } as Parameters<typeof db.folders.create>[0]);
    }
    return buildTopItems(
      folders,
      db.folders.find({ type: DIVIDER_TYPE }) as Row[],
      true
    );
  }, [db, folders]);

  const addDivider = useCallback(() => {
    const list = ensureStored();
    const index = keyBetween(list.at(-1)?.index ?? null, null);
    if (!index) return false;
    db.folders.create({
      parentId: null,
      type: DIVIDER_TYPE,
      data: '',
      index,
    } as Parameters<typeof db.folders.create>[0]);
    return true;
  }, [db, ensureStored]);

  const moveDivider = useCallback(
    (id: string, direction: 'up' | 'down') => {
      const list = ensureStored();
      const pos = list.findIndex(item => item.id === id);
      if (pos === -1) return false;
      const [before, after] =
        direction === 'up'
          ? [list[pos - 2] ?? null, list[pos - 1] ?? null]
          : [list[pos + 1] ?? null, list[pos + 2] ?? null];
      if ((direction === 'up' ? after : before) === null) return false;
      const index = keyBetween(before?.index ?? null, after?.index ?? null);
      if (!index) return false;
      db.folders.update(id, { index });
      return true;
    },
    [db, ensureStored]
  );

  const removeDivider = useCallback(
    (id: string) => {
      ensureStored();
      if (db.folders.get(id)) db.folders.delete(id);
    },
    [db, ensureStored]
  );

  /** index for a top folder dropped before/after another top item */
  const indexAt = useCallback(
    (at: 'before' | 'after', targetId: string) => {
      if (!stored) return null;
      const pos = items.findIndex(item => item.id === targetId);
      if (pos === -1) return null;
      return at === 'before'
        ? keyBetween(items[pos - 1]?.index ?? null, items[pos].index)
        : keyBetween(items[pos].index, items[pos + 1]?.index ?? null);
    },
    [items, stored]
  );

  return {
    items,
    stored,
    addDivider,
    moveDivider,
    removeDivider,
    indexAt,
  };
};
