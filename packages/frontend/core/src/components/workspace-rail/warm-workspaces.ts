import type {
  Workspace,
  WorkspaceMetadata,
  WorkspacesService,
} from '@affine/core/modules/workspace';
import { filter, firstValueFrom, map, race, timer } from 'rxjs';

/**
 * EclipSes: switching workspaces used to close the current one and show the
 * loading screen until the next one had loaded. Instead, the last few
 * workspaces stay open in memory (they keep syncing in the background), the
 * next one loads while the current page is still on screen, and the page
 * only changes once it is ready.
 */
const MAX_WARM = 5;
const READY_TIMEOUT_MS = 6000;

const warm = new Map<string, { workspace: Workspace; release: () => void }>();
const ready = new Set<string>();
/** The workspace on screen: never closed by the cache. */
let currentId: string | null = null;

export const setCurrentWarmWorkspace = (id: string | null) => {
  currentId = id;
};

/** Opens a workspace and keeps it open, dropping the least recently used. */
export const warmWorkspace = (
  workspacesService: WorkspacesService,
  meta: WorkspaceMetadata
): Workspace => {
  const existing = warm.get(meta.id);
  if (existing) {
    warm.delete(meta.id);
    warm.set(meta.id, existing);
    return existing.workspace;
  }
  const ref = workspacesService.open({ metadata: meta });
  warm.set(meta.id, { workspace: ref.workspace, release: ref.dispose });
  for (const [id, entry] of [...warm]) {
    if (warm.size <= MAX_WARM) break;
    if (id === meta.id || id === currentId) continue;
    warm.delete(id);
    ready.delete(id);
    entry.release();
  }
  return ref.workspace;
};

/** Closes workspaces that left the list (deleted, or after signing out). */
export const pruneWarmWorkspaces = (ids: string[]) => {
  // The list is briefly empty while it reloads: never close anything then.
  if (ids.length === 0) return;
  const keep = new Set(ids);
  for (const [id, entry] of [...warm]) {
    if (!keep.has(id) && id !== currentId) {
      warm.delete(id);
      ready.delete(id);
      entry.release();
    }
  }
};

/** Whether this workspace's root doc has already loaded once. */
export const isWorkspaceWarm = (id: string) => ready.has(id);

export const markWorkspaceReady = (id: string) => {
  if (warm.has(id)) ready.add(id);
};

/**
 * Resolves once the workspace's root doc is ready, or after a timeout so a
 * slow connection never blocks the switch.
 */
export const waitWorkspaceReady = async (workspace: Workspace) => {
  if (ready.has(workspace.id)) return;
  const isReady = await firstValueFrom(
    race(
      workspace.engine.doc.docState$(workspace.id).pipe(
        filter(state => state.ready),
        map(() => true)
      ),
      timer(READY_TIMEOUT_MS).pipe(map(() => false))
    )
  );
  if (isReady) markWorkspaceReady(workspace.id);
};
