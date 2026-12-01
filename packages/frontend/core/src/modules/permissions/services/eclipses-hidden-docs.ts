// EclipSes: pages the signed-in user cannot read (pages of another brand), as
// told by the server. The doc lists leave them out, so the sidebar, "All docs"
// and the search only show what the user can open. Owners and admins get an
// empty list.
import { LiveData, Service } from '@toeverything/infra';

import type { WorkspaceServerService } from '../../cloud';
import type { HiddenDocsProvider } from '../../doc/providers/hidden-docs';
import type { WorkspaceService } from '../../workspace';

const REFRESH_MS = 2 * 60 * 1000;

const sameIds = (a: ReadonlySet<string>, b: string[]) =>
  a.size === b.length && b.every(id => a.has(id));

export class EclipsesHiddenDocs extends Service implements HiddenDocsProvider {
  readonly hiddenDocIds$ = new LiveData<ReadonlySet<string>>(new Set());

  private timer: ReturnType<typeof setInterval> | null = null;
  private loading = false;
  private disposed = false;
  private readonly onFocus = () => {
    this.refresh().catch(() => {});
  };

  constructor(
    private readonly workspaceService: WorkspaceService,
    private readonly workspaceServerService: WorkspaceServerService
  ) {
    super();
    queueMicrotask(() => this.start());
  }

  private start() {
    if (this.disposed) return;
    const workspace = this.workspaceService.workspace;
    if (workspace.flavour === 'local' || workspace.openOptions.isSharedMode) {
      return;
    }
    this.onFocus();
    this.timer = setInterval(this.onFocus, REFRESH_MS);
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', this.onFocus);
    }
  }

  async refresh() {
    const server = this.workspaceServerService.server;
    if (!server || this.loading || this.disposed) return;
    this.loading = true;
    try {
      const workspaceId = this.workspaceService.workspace.id;
      const res = await server.fetch(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/eclipses/hidden-docs`
      );
      if (!res.ok) return;
      const body = (await res.json()) as { docIds?: unknown };
      const ids = Array.isArray(body.docIds)
        ? body.docIds.filter((id): id is string => typeof id === 'string')
        : [];
      if (!sameIds(this.hiddenDocIds$.value, ids)) {
        this.hiddenDocIds$.next(new Set(ids));
      }
    } catch {
      // offline or an older server: keep the last known list
    } finally {
      this.loading = false;
    }
  }

  override dispose() {
    super.dispose();
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', this.onFocus);
    }
  }
}
