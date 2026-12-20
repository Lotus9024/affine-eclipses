// EclipSes: a sidebar folder shared between two workspaces. The server mirrors
// the folder and everything inside it in both workspaces (same folder id in
// both), so a change in one shows up in the other. Here: the list of links of
// the current workspace (loaded on open, every minute and after a change), the
// "sincronizada" mark beside the folder name and the "⋯" menu item that shares
// the folder or stops the sync.
import {
  Button,
  MenuItem,
  Modal,
  notify,
  Tooltip,
  useConfirmModal,
} from '@affine/component';
import {
  type Server,
  WorkspaceServerService,
} from '@affine/core/modules/cloud';
import { WorkspaceService } from '@affine/core/modules/workspace';
import {
  CloudWorkspaceIcon,
  DoneIcon,
  ResetIcon,
  UnlinkIcon,
} from '@blocksuite/icons/rc';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';

import * as styles from './shared-folders.css';

export type SharedFolderLink = {
  id: string;
  folderId: string;
  role: 'source' | 'target';
  partner: { id: string; name: string };
};

type PartnerWorkspace = { id: string; name: string };

const REFRESH_MS = 60 * 1000;

const base = (workspaceId: string) =>
  `/api/workspaces/${encodeURIComponent(workspaceId)}/eclipses/shared-folders`;

const statusOf = (error: unknown) =>
  typeof error === 'object' && error && 'status' in error
    ? Number((error as { status: unknown }).status)
    : 0;

const NOT_AVAILABLE =
  'O servidor ainda não tem a pasta compartilhada entre workspaces.';

/** the reply is not the API (an older server answers with the app page) */
class NotAvailableError extends Error {
  readonly status = 404;
  constructor() {
    super(NOT_AVAILABLE);
  }
}

const readJson = async (res: Response) => {
  if (!res.headers.get('content-type')?.includes('application/json')) {
    throw new NotAvailableError();
  }
  return (await res.json()) as unknown;
};

const errorMessage = (error: unknown) => {
  if (error instanceof NotAvailableError) return NOT_AVAILABLE;
  const message = error instanceof Error ? error.message : '';
  // a server without the route ("Cannot GET /api/...")
  if (statusOf(error) === 404 && (!message || message.startsWith('Cannot '))) {
    return NOT_AVAILABLE;
  }
  return message || 'Não deu para falar com o servidor.';
};

const parseLinks = (body: unknown): SharedFolderLink[] => {
  const links = (body as { links?: unknown } | null)?.links;
  if (!Array.isArray(links)) return [];
  return links.filter(
    (link): link is SharedFolderLink =>
      !!link &&
      typeof link.id === 'string' &&
      typeof link.folderId === 'string' &&
      typeof link.partner?.id === 'string'
  );
};

const sameLinks = (a: SharedFolderLink[], b: SharedFolderLink[]) =>
  a.length === b.length &&
  a.every(
    (link, i) =>
      link.id === b[i].id &&
      link.folderId === b[i].folderId &&
      link.role === b[i].role &&
      link.partner.id === b[i].partner.id &&
      link.partner.name === b[i].partner.name
  );

/**
 * One list per workspace, shared by every folder node: it polls while at
 * least one node is on screen.
 */
class SharedFoldersStore {
  readonly links$ = new LiveData<SharedFolderLink[]>([]);
  private server: Server | null = null;
  private subscribers = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private loading = false;
  private readonly onTick = () => {
    this.refresh().catch(() => {});
  };

  constructor(private readonly workspaceId: string) {}

  subscribe(server: Server) {
    this.server = server;
    this.subscribers += 1;
    if (this.subscribers === 1) {
      this.onTick();
      this.timer = setInterval(this.onTick, REFRESH_MS);
      window.addEventListener('focus', this.onTick);
    }
    return () => {
      this.subscribers -= 1;
      if (this.subscribers > 0) return;
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      window.removeEventListener('focus', this.onTick);
    };
  }

  async refresh() {
    const server = this.server;
    if (!server || this.loading) return;
    this.loading = true;
    try {
      const res = await server.fetch(base(this.workspaceId));
      const links = parseLinks(await readJson(res));
      if (!sameLinks(this.links$.value, links)) this.links$.next(links);
    } catch (error) {
      // a server without the feature (404) has no links; other errors keep
      // the last known list
      if (statusOf(error) === 404 && this.links$.value.length) {
        this.links$.next([]);
      }
    } finally {
      this.loading = false;
    }
  }

  async request<T>(path: string, init?: { method: string; body?: unknown }) {
    const server = this.server;
    if (!server) throw new Error('Workspace sem servidor.');
    const res = await server.fetch(`${base(this.workspaceId)}${path}`, {
      method: init?.method ?? 'GET',
      headers:
        init?.body === undefined
          ? undefined
          : { 'content-type': 'application/json' },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      timeout: 60_000,
    });
    return (await readJson(res)) as T;
  }
}

const stores = new Map<string, SharedFoldersStore>();
const storeOf = (workspaceId: string) => {
  let store = stores.get(workspaceId);
  if (!store) {
    store = new SharedFoldersStore(workspaceId);
    stores.set(workspaceId, store);
  }
  return store;
};

/** The shared-folder links of the current workspace (live) and the actions */
export const useSharedFolders = () => {
  const server = useService(WorkspaceServerService).server;
  const workspace = useService(WorkspaceService).workspace;
  const enabled =
    !!server &&
    workspace.flavour !== 'local' &&
    !workspace.openOptions.isSharedMode;
  const store = useMemo(() => storeOf(workspace.id), [workspace.id]);

  useEffect(() => {
    if (!enabled || !server) return;
    return store.subscribe(server);
  }, [enabled, server, store]);

  const links = useLiveData(store.links$);
  const byFolder = useMemo(
    () => new Map(links.map(link => [link.folderId, link])),
    [links]
  );

  const partners = useCallback(async () => {
    const body = await store.request<{ workspaces?: PartnerWorkspace[] }>(
      '/partners'
    );
    return (body.workspaces ?? []).filter(
      ws => ws && typeof ws.id === 'string' && ws.id !== workspace.id
    );
  }, [store, workspace.id]);

  const share = useCallback(
    async (folderId: string, targetWorkspaceId: string) => {
      await store.request('', {
        method: 'POST',
        body: { folderId, targetWorkspaceId },
      });
      await store.refresh();
    },
    [store]
  );

  const unshare = useCallback(
    async (linkId: string) => {
      await store.request(`/${encodeURIComponent(linkId)}`, {
        method: 'DELETE',
      });
      await store.refresh();
    },
    [store]
  );

  return { enabled, links, byFolder, partners, share, unshare };
};

/** The "sincronizada" mark beside the folder name */
export const SharedFolderBadge = ({ link }: { link: SharedFolderLink }) => (
  <Tooltip content={`Sincronizada com ${link.partner.name}`}>
    <span className={styles.badge} data-eclipses-shared-folder>
      <ResetIcon />
    </span>
  </Tooltip>
);

const ShareFolderDialog = ({
  open,
  onOpenChange,
  folderName,
  loadPartners,
  onShare,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folderName: string;
  loadPartners: () => Promise<PartnerWorkspace[]>;
  onShare: (workspace: PartnerWorkspace) => Promise<void>;
}) => {
  const [workspaces, setWorkspaces] = useState<PartnerWorkspace[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setWorkspaces(null);
    setLoadError(null);
    setSelected(null);
    setBusy(false);
    loadPartners()
      .then(list => {
        if (cancelled) return;
        setWorkspaces(list);
        if (list.length === 1) setSelected(list[0].id);
      })
      .catch(error => {
        if (cancelled) return;
        setWorkspaces([]);
        setLoadError(errorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [loadPartners, open]);

  const submit = useCallback(() => {
    const target = workspaces?.find(ws => ws.id === selected);
    if (!target || busy) return;
    setBusy(true);
    onShare(target)
      .then(() => onOpenChange(false))
      .catch(() => {})
      .finally(() => setBusy(false));
  }, [busy, onOpenChange, onShare, selected, workspaces]);

  let content: ReactNode;
  if (!workspaces) {
    content = <div className={styles.empty}>Carregando workspaces…</div>;
  } else if (loadError) {
    content = <div className={styles.empty}>{loadError}</div>;
  } else if (!workspaces.length) {
    content = (
      <div className={styles.empty}>
        Nenhum outro workspace onde você é dono ou admin.
      </div>
    );
  } else {
    content = (
      <div className={styles.list}>
        {workspaces.map(ws => (
          <button
            key={ws.id}
            type="button"
            className={styles.option}
            data-selected={ws.id === selected}
            onClick={() => setSelected(ws.id)}
          >
            <CloudWorkspaceIcon className={styles.optionIcon} />
            <span className={styles.optionName}>{ws.name || ws.id}</span>
            {ws.id === selected ? (
              <DoneIcon className={styles.optionIcon} />
            ) : null}
          </button>
        ))}
      </div>
    );
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Compartilhar com outro workspace"
      width={440}
      contentOptions={{ style: { maxWidth: 'calc(100vw - 32px)' } }}
    >
      <div className={styles.body}>
        <span className={styles.hint}>
          A pasta {folderName ? `“${folderName}”` : ''} e tudo dentro dela
          passam a existir também no workspace escolhido. O que mudar em um
          aparece no outro, como se fosse a mesma pasta.
        </span>
        {content}
        <div className={styles.footer}>
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button
            variant="primary"
            disabled={!selected}
            loading={busy}
            onClick={submit}
          >
            Compartilhar
          </Button>
        </div>
      </div>
    </Modal>
  );
};

/**
 * The "⋯" menu operation of a folder ("Compartilhar com outro workspace" or
 * "Parar sincronização com <nome>") and its dialog. The dialog lives outside
 * the menu (the menu closes on select), so render `dialog` beside the node.
 */
export const useSharedFolderOperation = (
  folderId: string | null | undefined,
  folderName: string
) => {
  const { enabled, byFolder, partners, share, unshare } = useSharedFolders();
  const { openConfirmModal } = useConfirmModal();
  const [open, setOpen] = useState(false);
  const link = folderId ? byFolder.get(folderId) : undefined;

  const handleShare = useCallback(
    async (target: PartnerWorkspace) => {
      if (!folderId) return;
      try {
        await share(folderId, target.id);
        notify.success({
          title: 'Pasta compartilhada',
          message: `“${folderName}” agora está sincronizada com ${target.name}.`,
        });
      } catch (error) {
        notify.error({
          title: 'Não deu para compartilhar a pasta',
          message: errorMessage(error),
        });
        throw error;
      }
    },
    [folderId, folderName, share]
  );

  const handleStop = useCallback(() => {
    if (!link) return;
    openConfirmModal({
      title: `Parar sincronização com ${link.partner.name}?`,
      description: `“${folderName}” deixa de ser a mesma pasta nos dois workspaces. As cópias continuam nos dois, só param de se atualizar uma pela outra.`,
      confirmText: 'Parar sincronização',
      cancelText: 'Cancelar',
      confirmButtonOptions: { variant: 'error' },
      onConfirm: async () => {
        try {
          await unshare(link.id);
          notify.success({
            title: 'Sincronização parada',
            message: `“${folderName}” não está mais sincronizada com ${link.partner.name}.`,
          });
        } catch (error) {
          notify.error({
            title: 'Não deu para parar a sincronização',
            message: errorMessage(error),
          });
        }
      },
    });
  }, [folderName, link, openConfirmModal, unshare]);

  const menuItem =
    enabled && folderId ? (
      link ? (
        <MenuItem prefixIcon={<UnlinkIcon />} onClick={handleStop}>
          Parar sincronização com {link.partner.name}
        </MenuItem>
      ) : (
        <MenuItem prefixIcon={<ResetIcon />} onClick={() => setOpen(true)}>
          Compartilhar com outro workspace
        </MenuItem>
      )
    ) : null;

  const dialog =
    enabled && open ? (
      <ShareFolderDialog
        open={open}
        onOpenChange={setOpen}
        folderName={folderName}
        loadPartners={partners}
        onShare={handleShare}
      />
    ) : null;

  return { link, menuItem, dialog };
};
