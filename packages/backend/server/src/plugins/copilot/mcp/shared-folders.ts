// EclipSes: shared folders. A sidebar folder of one workspace ("Geral" in
// EclipSes) is linked to another workspace (RoViolet) and from then on it is
// the same folder in both: its subfolders, its pages (and the sub-pages they
// link), their titles, icons and properties and the page content are mirrored
// both ways. The folder and every page keep the same ids in both workspaces.
//
// How it stays in sync:
// - page content: every update stored for a mirrored page is copied, as is,
//   into the other workspace and broadcast to its open clients (both copies
//   share one Yjs history, so the updates apply directly);
// - sidebar rows, page list entries, icons and properties: merged row by row
//   against the last synced state of the link (`state`), so an edit or a
//   deletion made on either side wins over the side that did not change;
// - a full pass (content diff included) runs when the link is created, after
//   the server starts and every hour, to repair anything missed.
// Stopping the sync keeps the copies in both workspaces.
import { createHash, randomUUID } from 'node:crypto';

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaClient, WorkspaceMemberStatus } from '@prisma/client';
import * as Y from 'yjs';

import { EventBus, OnEvent } from '../../../base';
import { PgWorkspaceDocStorageAdapter } from '../../../core/doc';
import { setEclipsesBlobPartners } from '../../../core/workspaces/eclipses-blob-fallback';
import { WorkspaceBlobStorage } from '../../../core/storage';
import { Models, WorkspaceRole } from '../../../models';
import { orderKeyBetween } from './fractional-indexing';
import type { WorkspaceMcpToolDefinition } from './provider';
import { tableDelete, tableRows, tableUpsert } from './workspace-data';

const MAX_LINK_DEPTH = 6;
const MAX_DOCS = 3000;
const STRUCTURE_DELAY_MS = 1500;
const LINKS_DELAY_MS = 4000;
const ROOT_KEY = '$root';

type FolderRow = {
  id: string;
  parentId?: string | null;
  type: string;
  data: string;
  index: string;
};

type LinkState = {
  rows?: Record<string, string>;
  pages?: Record<string, string>;
  icons?: Record<string, string>;
  props?: Record<string, string>;
  docs?: string[];
};

export type SharedFolderLink = {
  id: string;
  sourceWorkspaceId: string;
  targetWorkspaceId: string;
  folderId: string;
  createdBy: string | null;
  createdAt: Date;
  state: LinkState;
};

type DbLink = {
  id: string;
  source_workspace_id: string;
  target_workspace_id: string;
  folder_id: string;
  created_by: string | null;
  created_at: Date;
  state: LinkState | string | null;
};

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS eclipses_shared_folders (
    id text PRIMARY KEY,
    source_workspace_id text NOT NULL,
    target_workspace_id text NOT NULL,
    folder_id text NOT NULL,
    created_by text,
    created_at timestamptz NOT NULL DEFAULT now(),
    state jsonb NOT NULL DEFAULT '{}'::jsonb
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS eclipses_shared_folders_pair
    ON eclipses_shared_folders (folder_id, target_workspace_id)`,
];

type SyncOptions = {
  /** workspace whose change started the pass (wins a two-sided conflict) */
  changedWorkspaceId?: string;
  /** recompute the whole page set (sub-pages included) */
  recomputeAll?: boolean;
  /** pages whose links are followed again */
  frontier?: string[];
  /** exchange the content of every page (not only new ones) */
  contentAll?: boolean;
  /** sidebar, page list, icons or properties changed */
  structural?: boolean;
};

/** A loaded workspace doc and its state before the pass changed it. */
class Loaded {
  readonly before: Uint8Array;
  constructor(
    readonly workspaceId: string,
    readonly docId: string,
    readonly doc: Y.Doc
  ) {
    this.before = Y.encodeStateVector(doc);
  }
}

function toUint8Array(bin: Uint8Array | Buffer): Uint8Array {
  return new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength);
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value as object).sort();
    return `{${keys
      .map(
        k =>
          `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`
      )
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * Three-way merge of keyed values against the last synced hashes. Returns the
 * new synced hashes. `a`/`b` hold the current values of each side.
 */
function merge3<T>(
  keys: Iterable<string>,
  a: Map<string, T>,
  b: Map<string, T>,
  base: Record<string, string>,
  winnerIsA: boolean,
  hash: (value: T) => string,
  ops: {
    toA: (key: string, value: T) => void;
    toB: (key: string, value: T) => void;
    delA: (key: string) => void;
    delB: (key: string) => void;
  }
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const key of keys) {
    const va = a.get(key);
    const vb = b.get(key);
    const ha = va === undefined ? null : hash(va);
    const hb = vb === undefined ? null : hash(vb);
    const h0 = base[key] ?? null;
    if (ha === hb) {
      if (ha !== null) next[key] = ha;
      continue;
    }
    let takeA: boolean;
    if (ha === h0) takeA = false;
    else if (hb === h0) takeA = true;
    else takeA = winnerIsA;
    if (takeA) {
      if (va === undefined) ops.delB(key);
      else {
        ops.toB(key, va);
        next[key] = ha!;
      }
    } else if (vb === undefined) ops.delA(key);
    else {
      ops.toA(key, vb);
      next[key] = hb!;
    }
  }
  return next;
}

// ------------------------------------------------------------ doc helpers ---

function folderRows(doc: Y.Doc): FolderRow[] {
  return (tableRows(doc) as FolderRow[]).filter(row => row.id);
}

/** The root row and every row under it. */
function subtreeOf(rows: FolderRow[], rootId: string) {
  const root = rows.find(r => r.id === rootId && r.type === 'folder') ?? null;
  const byParent = new Map<string, FolderRow[]>();
  for (const row of rows) {
    if (!row.parentId) continue;
    const list = byParent.get(row.parentId) ?? [];
    list.push(row);
    byParent.set(row.parentId, list);
  }
  const inside = new Map<string, FolderRow>();
  if (!root) return { root, inside };
  const walk = (parentId: string, depth: number) => {
    if (depth > 50) return;
    for (const row of byParent.get(parentId) ?? []) {
      if (inside.has(row.id)) continue;
      inside.set(row.id, row);
      if (row.type === 'folder') walk(row.id, depth + 1);
    }
  };
  walk(root.id, 0);
  return { root, inside };
}

function pagesArray(root: Y.Doc): Y.Array<unknown> {
  const meta = root.getMap<unknown>('meta');
  let pages = meta.get('pages');
  if (!(pages instanceof Y.Array)) {
    pages = new Y.Array<unknown>();
    meta.set('pages', pages);
  }
  return pages as Y.Array<unknown>;
}

const PAGE_FIELDS = [
  'title',
  'createDate',
  'updatedDate',
  'trash',
  'trashDate',
] as const;

type PageEntry = Partial<Record<(typeof PAGE_FIELDS)[number], unknown>>;

function pageEntries(root: Y.Doc) {
  const out = new Map<string, PageEntry>();
  for (const page of pagesArray(root).toArray()) {
    if (!(page instanceof Y.Map)) continue;
    const id = page.get('id');
    if (typeof id !== 'string') continue;
    const entry: PageEntry = {};
    for (const field of PAGE_FIELDS) {
      const value = page.get(field);
      if (value !== undefined && value !== null) entry[field] = value;
    }
    out.set(id, entry);
  }
  return out;
}

function writePageEntry(root: Y.Doc, docId: string, entry: PageEntry) {
  const pages = pagesArray(root);
  let page = pages
    .toArray()
    .find(
      (p): p is Y.Map<unknown> => p instanceof Y.Map && p.get('id') === docId
    );
  if (!page) {
    page = new Y.Map<unknown>();
    pages.push([page]);
    page.set('id', docId);
    page.set('tags', new Y.Array<unknown>());
  }
  for (const field of PAGE_FIELDS) {
    const value = entry[field];
    if (value === undefined || value === null) {
      if (page.has(field)) page.delete(field);
    } else if (stable(page.get(field)) !== stable(value)) {
      page.set(field, value);
    }
  }
}

function removePageEntry(root: Y.Doc, docId: string) {
  const pages = pagesArray(root);
  const list = pages.toArray();
  for (let i = list.length - 1; i >= 0; i--) {
    const page = list[i];
    if (page instanceof Y.Map && page.get('id') === docId) pages.delete(i, 1);
  }
}

function rowMap(doc: Y.Doc, keys: Iterable<string>) {
  const rows = new Map<string, Record<string, unknown>>();
  const all = tableRows(doc) as Record<string, unknown>[];
  const wanted = new Set(keys);
  for (const row of all) {
    const id = row.id;
    if (typeof id === 'string' && wanted.has(id)) {
      const { id: _id, ...rest } = row;
      rows.set(id, rest);
    }
  }
  return rows;
}

function writeRow(
  doc: Y.Doc,
  id: string,
  value: Record<string, unknown>,
  current: Record<string, unknown> | undefined
) {
  const data: Record<string, unknown> = { id, ...value };
  // fields gone from the other side
  for (const field of Object.keys(current ?? {})) {
    if (!(field in value)) data[field] = null;
  }
  tableUpsert(doc, id, data);
}

/** Pages a page links to: references in its text, linked/synced doc blocks. */
export function linkedPageIds(doc: Y.Doc): Set<string> {
  const out = new Set<string>();
  const blocks = doc.getMap<unknown>('blocks');
  for (const block of blocks.values()) {
    if (!(block instanceof Y.Map)) continue;
    const flavour = block.get('sys:flavour');
    if (
      flavour === 'affine:embed-linked-doc' ||
      flavour === 'affine:embed-synced-doc'
    ) {
      const pageId = block.get('prop:pageId');
      if (typeof pageId === 'string' && pageId) out.add(pageId);
    }
    for (const value of block.values()) {
      if (!(value instanceof Y.Text)) continue;
      for (const op of value.toDelta() as {
        attributes?: { reference?: { pageId?: string } };
      }[]) {
        const pageId = op.attributes?.reference?.pageId;
        if (typeof pageId === 'string' && pageId) out.add(pageId);
      }
    }
  }
  return out;
}

function normalizeName(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Blob keys used by a page: images, attachments and other file blocks. */
function blobKeysOf(doc: Y.Doc): Set<string> {
  const keys = new Set<string>();
  const blocks = doc.getMap<unknown>('blocks');
  for (const block of blocks.values()) {
    if (!(block instanceof Y.Map)) continue;
    for (const field of ['prop:sourceId', 'prop:blobId', 'prop:background']) {
      const value = block.get(field);
      if (typeof value === 'string' && value && !value.includes('/')) {
        keys.add(value);
      }
    }
  }
  return keys;
}

async function streamToBuffer(body: unknown): Promise<Buffer> {
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
    chunks.push(
      typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk)
    );
  }
  return Buffer.concat(chunks);
}

// --------------------------------------------------------------- service ---

@Injectable()
export class EclipsesSharedFolders implements OnModuleInit {
  private readonly logger = new Logger(EclipsesSharedFolders.name);
  private links: SharedFolderLink[] = [];
  private readonly docSets = new Map<string, Set<string>>();
  private readonly chains = new Map<string, Promise<unknown>>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly pending = new Map<string, SyncOptions>();
  private ready: Promise<void> | null = null;

  constructor(
    private readonly storage: PgWorkspaceDocStorageAdapter,
    private readonly db: PrismaClient,
    private readonly models: Models,
    private readonly event: EventBus,
    private readonly blobs: WorkspaceBlobStorage
  ) {}

  onModuleInit() {
    setEclipsesBlobPartners(workspaceId => this.partnersOf(workspaceId));
    this.ready = this.boot().catch(error => {
      this.logger.error('Shared folders failed to start', error as Error);
    });
  }

  private async boot() {
    for (const statement of SCHEMA) await this.db.$executeRawUnsafe(statement);
    await this.reload();
    // full pass shortly after the start (not blocking the boot)
    setTimeout(() => this.syncAllLinks(), 30_000).unref?.();
  }

  private async reload() {
    const rows = await this.db.$queryRawUnsafe<DbLink[]>(
      'SELECT * FROM eclipses_shared_folders ORDER BY created_at'
    );
    this.links = rows.map(row => ({
      id: row.id,
      sourceWorkspaceId: row.source_workspace_id,
      targetWorkspaceId: row.target_workspace_id,
      folderId: row.folder_id,
      createdBy: row.created_by,
      createdAt: row.created_at,
      state:
        typeof row.state === 'string'
          ? (JSON.parse(row.state) as LinkState)
          : (row.state ?? {}),
    }));
    for (const link of this.links) {
      if (!this.docSets.has(link.id)) {
        this.docSets.set(link.id, new Set(link.state.docs ?? []));
      }
    }
  }

  private async saveState(link: SharedFolderLink) {
    await this.db.$executeRawUnsafe(
      'UPDATE eclipses_shared_folders SET state = $2::jsonb WHERE id = $1',
      link.id,
      JSON.stringify(link.state)
    );
  }

  // ------------------------------------------------------------- queries ---

  partnersOf(workspaceId: string): string[] {
    const out = new Set<string>();
    for (const link of this.links) {
      if (link.sourceWorkspaceId === workspaceId) {
        out.add(link.targetWorkspaceId);
      } else if (link.targetWorkspaceId === workspaceId) {
        out.add(link.sourceWorkspaceId);
      }
    }
    return [...out];
  }

  async linksOf(workspaceId: string) {
    await this.ready;
    return this.links.filter(
      l =>
        l.sourceWorkspaceId === workspaceId ||
        l.targetWorkspaceId === workspaceId
    );
  }

  async getLink(id: string) {
    await this.ready;
    return this.links.find(l => l.id === id) ?? null;
  }

  async workspaceName(workspaceId: string) {
    const workspace = await this.models.workspace.get(workspaceId);
    if (workspace?.name) return workspace.name;
    const record = await this.storage.getDoc(workspaceId, workspaceId);
    if (record?.bin) {
      const doc = new Y.Doc();
      Y.applyUpdate(doc, toUint8Array(record.bin));
      const name = doc.getMap<unknown>('meta').get('name');
      doc.destroy();
      if (typeof name === 'string' && name) return name;
    }
    return workspaceId;
  }

  // ------------------------------------------------------------- actions ---

  async create(
    sourceWorkspaceId: string,
    folderId: string,
    targetWorkspaceId: string,
    userId: string
  ) {
    await this.ready;
    if (sourceWorkspaceId === targetWorkspaceId) {
      throw new Error('Escolha outro workspace');
    }
    const folders = await this.load(
      sourceWorkspaceId,
      this.tableDocId(sourceWorkspaceId, 'folders')
    );
    const rows = folders ? folderRows(folders.doc) : [];
    folders?.doc.destroy();
    if (!rows.some(r => r.id === folderId && r.type === 'folder')) {
      throw new Error('Pasta não encontrada');
    }
    for (const link of this.links) {
      if (link.folderId !== folderId) continue;
      const pair = [link.sourceWorkspaceId, link.targetWorkspaceId];
      if (pair.includes(targetWorkspaceId)) {
        throw new Error('Esta pasta já está sincronizada com esse workspace');
      }
    }
    // a folder inside another shared folder is already mirrored
    const ancestors = new Set<string>();
    let current = rows.find(r => r.id === folderId)?.parentId ?? null;
    while (current && !ancestors.has(current)) {
      ancestors.add(current);
      current = rows.find(r => r.id === current)?.parentId ?? null;
    }
    if (
      this.links.some(
        l =>
          ancestors.has(l.folderId) &&
          [l.sourceWorkspaceId, l.targetWorkspaceId].includes(sourceWorkspaceId)
      )
    ) {
      throw new Error('Esta pasta já está dentro de uma pasta sincronizada');
    }

    const id = randomUUID();
    await this.db.$executeRawUnsafe(
      `INSERT INTO eclipses_shared_folders
        (id, source_workspace_id, target_workspace_id, folder_id, created_by)
       VALUES ($1, $2, $3, $4, $5)`,
      id,
      sourceWorkspaceId,
      targetWorkspaceId,
      folderId,
      userId
    );
    await this.reload();
    const link = this.links.find(l => l.id === id)!;
    await this.enqueue(link.id, () =>
      this.syncLink(link, {
        changedWorkspaceId: sourceWorkspaceId,
        recomputeAll: true,
        contentAll: true,
      })
    );
    return link;
  }

  async remove(id: string) {
    await this.ready;
    await this.db.$executeRawUnsafe(
      'DELETE FROM eclipses_shared_folders WHERE id = $1',
      id
    );
    this.docSets.delete(id);
    await this.reload();
  }

  // -------------------------------------------------------------- events ---

  @OnEvent('eclipses.doc.pushed')
  async onDocPushed({
    workspaceId,
    docId,
    updates,
    editorId,
  }: Events['eclipses.doc.pushed']) {
    if (!this.links.length) return;
    const structural = new Set([
      workspaceId,
      this.tableDocId(workspaceId, 'folders'),
      this.tableDocId(workspaceId, 'explorerIcon'),
      this.tableDocId(workspaceId, 'docProperties'),
    ]);
    for (const link of this.links) {
      const partner =
        link.sourceWorkspaceId === workspaceId
          ? link.targetWorkspaceId
          : link.targetWorkspaceId === workspaceId
            ? link.sourceWorkspaceId
            : null;
      if (!partner) continue;
      if (this.docSets.get(link.id)?.has(docId)) {
        try {
          await this.forward(partner, docId, updates, editorId);
        } catch (error) {
          this.logger.warn(
            `Mirror of ${docId} to ${partner} failed: ${(error as Error).message}`
          );
        }
        this.schedule(link, LINKS_DELAY_MS, {
          changedWorkspaceId: workspaceId,
          frontier: [docId],
        });
      } else if (structural.has(docId)) {
        this.schedule(link, STRUCTURE_DELAY_MS, {
          changedWorkspaceId: workspaceId,
          structural: true,
        });
      }
    }
  }

  @Cron(CronExpression.EVERY_HOUR)
  async hourly() {
    await this.ready;
    this.syncAllLinks(true);
  }

  private syncAllLinks(contentAll = true) {
    for (const link of this.links) {
      this.enqueue(link.id, () =>
        this.syncLink(link, { recomputeAll: true, contentAll })
      ).catch(() => undefined);
    }
  }

  private schedule(link: SharedFolderLink, delay: number, opts: SyncOptions) {
    const merged = this.pending.get(link.id) ?? {};
    this.pending.set(link.id, {
      changedWorkspaceId: opts.changedWorkspaceId ?? merged.changedWorkspaceId,
      frontier: [...(merged.frontier ?? []), ...(opts.frontier ?? [])],
      recomputeAll: merged.recomputeAll || opts.recomputeAll,
      contentAll: merged.contentAll || opts.contentAll,
      structural: merged.structural || opts.structural,
    });
    clearTimeout(this.timers.get(link.id));
    this.timers.set(
      link.id,
      setTimeout(() => {
        this.timers.delete(link.id);
        const options = this.pending.get(link.id) ?? {};
        this.pending.delete(link.id);
        this.enqueue(link.id, async () => {
          // an edited page: a full pass only when it links a new page
          if (
            !options.structural &&
            !options.recomputeAll &&
            !(await this.linksNewPage(link, options))
          ) {
            return;
          }
          await this.syncLink(link, options);
        }).catch(() => undefined);
      }, delay)
    );
  }

  private enqueue<T>(label: string, task: () => Promise<T>): Promise<T> {
    // one sync at a time: links of the same folder write the same docs, and
    // parallel passes fail on the doc locks ("Too many concurrent writings")
    const key = 'all';
    const previous = this.chains.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    const tail = next.catch(error => {
      this.logger.error(`Shared folder sync ${label} failed`, error as Error);
    });
    this.chains.set(key, tail);
    void tail.finally(() => {
      if (this.chains.get(key) === tail) this.chains.delete(key);
    });
    return next;
  }

  private async linksNewPage(link: SharedFolderLink, opts: SyncOptions) {
    const docs = this.docSets.get(link.id) ?? new Set<string>();
    const workspaceId = opts.changedWorkspaceId ?? link.sourceWorkspaceId;
    for (const docId of new Set(opts.frontier ?? [])) {
      const loaded = await this.load(workspaceId, docId);
      if (!loaded) continue;
      const links = linkedPageIds(loaded.doc);
      loaded.doc.destroy();
      for (const linked of links) if (!docs.has(linked)) return true;
    }
    return false;
  }

  // ------------------------------------------------------------- storage ---

  private tableDocId(workspaceId: string, table: string) {
    return `db$${workspaceId}$${table}`;
  }

  private async load(workspaceId: string, docId: string) {
    const record = await this.storage.getDoc(workspaceId, docId);
    if (!record?.bin) return null;
    const doc = new Y.Doc();
    Y.applyUpdate(doc, toUint8Array(record.bin));
    return new Loaded(workspaceId, docId, doc);
  }

  private async loadOrEmpty(workspaceId: string, docId: string) {
    return (
      (await this.load(workspaceId, docId)) ??
      new Loaded(workspaceId, docId, new Y.Doc())
    );
  }

  /** Stores what the pass changed in a loaded doc and tells open clients. */
  private async commit(loaded: Loaded) {
    const update = Y.encodeStateAsUpdate(loaded.doc, loaded.before);
    if (update.byteLength <= 2) return false;
    await this.push(loaded.workspaceId, loaded.docId, [update]);
    return true;
  }

  private async push(
    workspaceId: string,
    docId: string,
    updates: Uint8Array[],
    editorId?: string
  ) {
    const timestamp = await this.storage.pushDocUpdates(
      workspaceId,
      docId,
      updates,
      editorId,
      true
    );
    this.event.emit('doc.updates.pushed', {
      spaceType: 'workspace',
      spaceId: workspaceId,
      docId,
      updates,
      timestamp,
      editor: editorId,
    });
  }

  private async forward(
    workspaceId: string,
    docId: string,
    updates: Uint8Array[],
    editorId?: string
  ) {
    await this.push(workspaceId, docId, updates, editorId);
  }

  /** Exchanges what each copy of a page is missing. */
  private async syncContent(a: string, b: string, docId: string) {
    const [docA, docB] = await Promise.all([
      this.storage.getDocDiff(a, docId),
      this.storage.getDocDiff(b, docId),
    ]);
    if (!docA && !docB) return;
    if (docA && !docB) {
      await this.push(b, docId, [toUint8Array(docA.missing)]);
      return;
    }
    if (docB && !docA) {
      await this.push(a, docId, [toUint8Array(docB.missing)]);
      return;
    }
    const toB = await this.storage.getDocDiff(a, docId, docB!.state);
    const toA = await this.storage.getDocDiff(b, docId, docA!.state);
    if (toB && toB.missing.byteLength > 2) {
      await this.push(b, docId, [toUint8Array(toB.missing)]);
    }
    if (toA && toA.missing.byteLength > 2) {
      await this.push(a, docId, [toUint8Array(toA.missing)]);
    }
  }

  // ---------------------------------------------------------------- pass ---

  private async syncLink(link: SharedFolderLink, opts: SyncOptions) {
    if (!this.links.some(l => l.id === link.id)) return;
    const A = link.sourceWorkspaceId;
    const B = link.targetWorkspaceId;
    const winnerIsA = (opts.changedWorkspaceId ?? A) === A;
    const state = link.state;

    const [foldA, foldB] = await Promise.all([
      this.loadOrEmpty(A, this.tableDocId(A, 'folders')),
      this.loadOrEmpty(B, this.tableDocId(B, 'folders')),
    ]);
    try {
      // ---- the folder itself
      const rowsA = folderRows(foldA.doc);
      const rowsB = folderRows(foldB.doc);
      const treeA = subtreeOf(rowsA, link.folderId);
      const treeB = subtreeOf(rowsB, link.folderId);
      if (!treeA.root && !treeB.root) {
        this.logger.warn(`Shared folder ${link.folderId} is gone; unlinking`);
        await this.remove(link.id);
        return;
      }
      if (state.rows?.[ROOT_KEY] && (!treeA.root || !treeB.root)) {
        // deleted on one side after the link: stop syncing, keep the other
        this.logger.log(
          `Shared folder ${link.folderId} deleted in one workspace; unlinking`
        );
        await this.remove(link.id);
        return;
      }
      if (!treeB.root && treeA.root) {
        const top = rowsB
          .filter(r => !r.parentId)
          .map(r => r.index)
          .sort();
        tableUpsert(foldB.doc, link.folderId, {
          id: link.folderId,
          type: 'folder',
          data: treeA.root.data,
          parentId: null,
          index: orderKeyBetween(top[top.length - 1] ?? null, null),
        });
      } else if (!treeA.root && treeB.root) {
        const top = rowsA
          .filter(r => !r.parentId)
          .map(r => r.index)
          .sort();
        tableUpsert(foldA.doc, link.folderId, {
          id: link.folderId,
          type: 'folder',
          data: treeB.root.data,
          parentId: null,
          index: orderKeyBetween(top[top.length - 1] ?? null, null),
        });
      }

      // root name + rows under it
      const nameA = new Map<string, string>();
      const nameB = new Map<string, string>();
      if (treeA.root) nameA.set(ROOT_KEY, treeA.root.data);
      if (treeB.root) nameB.set(ROOT_KEY, treeB.root.data);
      if (!treeA.root && treeB.root) nameA.set(ROOT_KEY, treeB.root.data);
      if (!treeB.root && treeA.root) nameB.set(ROOT_KEY, treeA.root.data);
      const rootBase = merge3(
        [ROOT_KEY],
        nameA,
        nameB,
        state.rows ?? {},
        winnerIsA,
        v => v,
        {
          toA: (_k, v) => tableUpsert(foldA.doc, link.folderId, { data: v }),
          toB: (_k, v) => tableUpsert(foldB.doc, link.folderId, { data: v }),
          delA: () => undefined,
          delB: () => undefined,
        }
      );
      const rowHash = (r: FolderRow) =>
        stable([r.parentId ?? null, r.type, r.data, r.index]);
      const copyRow = (doc: Y.Doc, r: FolderRow) =>
        tableUpsert(doc, r.id, {
          id: r.id,
          parentId: r.parentId ?? null,
          type: r.type,
          data: r.data,
          index: r.index,
        });
      const rowsBase = merge3(
        new Set([...treeA.inside.keys(), ...treeB.inside.keys()]),
        treeA.inside,
        treeB.inside,
        state.rows ?? {},
        winnerIsA,
        rowHash,
        {
          toA: (_k, r) => copyRow(foldA.doc, r),
          toB: (_k, r) => copyRow(foldB.doc, r),
          delA: k => tableDelete(foldA.doc, k, 'id'),
          delB: k => tableDelete(foldB.doc, k, 'id'),
        }
      );
      state.rows = { ...rowsBase, ...rootBase };

      // the merged tree (same on both sides now)
      const merged = subtreeOf(folderRows(foldA.doc), link.folderId);
      const folderIds = new Set<string>([link.folderId]);
      const rowDocs = new Set<string>();
      for (const row of merged.inside.values()) {
        if (row.type === 'folder') folderIds.add(row.id);
        else if (row.type === 'doc' && row.data) rowDocs.add(row.data);
      }

      // ---- the pages: sidebar rows + the pages they link (sub-pages)
      const [rootA, rootB] = await Promise.all([
        this.loadOrEmpty(A, A),
        this.loadOrEmpty(B, B),
      ]);
      try {
        const pagesA = pageEntries(rootA.doc);
        const pagesB = pageEntries(rootB.doc);
        const previous = this.docSets.get(link.id) ?? new Set<string>();
        const docs = opts.recomputeAll
          ? new Set(rowDocs)
          : new Set([...previous, ...rowDocs]);
        const frontier = opts.recomputeAll
          ? [...rowDocs]
          : [
              ...[...rowDocs].filter(id => !previous.has(id)),
              ...(opts.frontier ?? []),
            ];
        // pages placed in the sidebar outside this folder stay out
        const placedElsewhere = new Set<string>();
        for (const rows of [folderRows(foldA.doc), folderRows(foldB.doc)]) {
          const tree = subtreeOf(rows, link.folderId);
          for (const row of rows) {
            if (row.type === 'doc' && row.data && !tree.inside.has(row.id)) {
              placedElsewhere.add(row.data);
            }
          }
        }
        let next = [...new Set(frontier)];
        for (
          let depth = 0;
          depth < MAX_LINK_DEPTH && next.length && docs.size < MAX_DOCS;
          depth++
        ) {
          const found: string[] = [];
          for (const docId of next) {
            const side = pagesA.has(docId) ? A : pagesB.has(docId) ? B : null;
            if (!side) continue;
            const loaded = await this.load(side, docId);
            if (!loaded) continue;
            for (const linked of linkedPageIds(loaded.doc)) {
              if (docs.has(linked) || placedElsewhere.has(linked)) continue;
              if (!pagesA.has(linked) && !pagesB.has(linked)) continue;
              if (docs.size >= MAX_DOCS) break;
              docs.add(linked);
              found.push(linked);
            }
            loaded.doc.destroy();
          }
          next = found;
        }

        // page list entries
        const entryHash = (e: PageEntry) => stable(e);
        state.pages = merge3(
          docs,
          pagesA,
          pagesB,
          state.pages ?? {},
          winnerIsA,
          entryHash,
          {
            toA: (k, e) => writePageEntry(rootA.doc, k, e),
            toB: (k, e) => writePageEntry(rootB.doc, k, e),
            delA: k => removePageEntry(rootA.doc, k),
            delB: k => removePageEntry(rootB.doc, k),
          }
        );
        await this.commit(rootA);
        await this.commit(rootB);
        await this.commit(foldA);
        await this.commit(foldB);

        // icons and properties
        const iconKeys = new Set<string>([
          ...[...folderIds].map(id => `folder:${id}`),
          ...[...docs].map(id => `doc:${id}`),
        ]);
        state.icons = await this.mergeTable(
          link,
          'explorerIcon',
          iconKeys,
          state.icons ?? {},
          winnerIsA
        );
        state.props = await this.mergeTable(
          link,
          'docProperties',
          docs,
          state.props ?? {},
          winnerIsA
        );

        // page content: new pages (or all of them on a full pass)
        const known = new Set(state.docs ?? []);
        for (const docId of docs) {
          if (!opts.contentAll && known.has(docId)) continue;
          try {
            await this.syncContent(A, B, docId);
          } catch (error) {
            this.logger.warn(
              `Content sync of ${docId} failed: ${(error as Error).message}`
            );
          }
        }

        state.docs = [...docs];
        this.docSets.set(link.id, docs);
        await this.saveState(link);
      } finally {
        rootA.doc.destroy();
        rootB.doc.destroy();
      }
    } finally {
      foldA.doc.destroy();
      foldB.doc.destroy();
    }
  }

  // ---------------------------------------------------------- split brand ---

  /**
   * Moves a top sidebar folder (a brand) into a new workspace of its own: the
   * workspace is created (same owner, folder icon as its logo), the folder is
   * copied with the shared-folder pass (sub-folders, pages, sub-pages, icons,
   * properties, content), then the files, the employees of the brand (their
   * clock, agenda and ticket assignments) and their accounts as members. With
   * `removeFromSource` the pages go to the trash of the source workspace and
   * the folder and the brand employees leave it.
   */
  async splitFolder(
    sourceWorkspaceId: string,
    folderId: string,
    ownerId: string,
    opts: { name?: string; dryRun?: boolean; removeFromSource?: boolean }
  ) {
    await this.ready;
    const A = sourceWorkspaceId;
    const folders = await this.loadOrEmpty(A, this.tableDocId(A, 'folders'));
    const rows = folderRows(folders.doc);
    folders.doc.destroy();
    const tree = subtreeOf(rows, folderId);
    if (!tree.root) throw new Error('Pasta não encontrada');
    if (tree.root.parentId) throw new Error('Use uma pasta do topo (marca)');
    if (this.links.some(l => l.folderId === folderId)) {
      throw new Error(
        'Esta pasta está sincronizada; pare a sincronização antes'
      );
    }
    const brand = tree.root.data;
    const name = (opts.name ?? brand).trim() || brand;
    const brandKey = normalizeName(brand);

    const employeesDoc = await this.loadOrEmpty(
      A,
      this.tableDocId(A, 'employees')
    );
    const employees = (
      tableRows(employeesDoc.doc) as Record<string, unknown>[]
    ).filter(e => normalizeName(String(e.brand ?? '')) === brandKey);
    employeesDoc.doc.destroy();
    const employeeIds = new Set(employees.map(e => String(e.id)));
    const userIds = [
      ...new Set(
        employees
          .map(e => (typeof e.userId === 'string' ? e.userId : ''))
          .filter(id => id && id !== ownerId)
      ),
    ];

    if (opts.dryRun) {
      const docs = await this.collectDocs(A, rows, folderId);
      return {
        dry_run: true,
        brand,
        name,
        folders: [...tree.inside.values()].filter(r => r.type === 'folder')
          .length,
        sidebar_pages: [...tree.inside.values()].filter(r => r.type === 'doc')
          .length,
        pages_with_subpages: docs.size,
        employees: employees.map(e => e.name),
        members_to_add: userIds.length,
        remove_from_source: !!opts.removeFromSource,
      };
    }

    // ---- the workspace
    const workspace = await this.models.workspace.create(ownerId);
    const B = workspace.id;
    await this.models.workspace.update(B, {
      name,
      enableDocEmbedding: false,
    });
    const root = new Y.Doc();
    const meta = root.getMap<unknown>('meta');
    meta.set('name', name);
    meta.set('pages', new Y.Array<unknown>());
    await this.push(B, B, [Y.encodeStateAsUpdate(root)]);
    root.destroy();

    // ---- folder, pages and content (one full shared-folder pass)
    const id = randomUUID();
    await this.db.$executeRawUnsafe(
      `INSERT INTO eclipses_shared_folders
        (id, source_workspace_id, target_workspace_id, folder_id, created_by)
       VALUES ($1, $2, $3, $4, $5)`,
      id,
      A,
      B,
      folderId,
      ownerId
    );
    await this.reload();
    const link = this.links.find(l => l.id === id)!;
    await this.enqueue(link.id, () =>
      this.syncLink(link, {
        changedWorkspaceId: A,
        recomputeAll: true,
        contentAll: true,
      })
    );
    const docs = new Set(this.docSets.get(link.id) ?? []);
    // the copy stands alone from here on
    await this.remove(link.id);

    // ---- files used by the pages, icons and employee photos
    const blobKeys = new Set<string>();
    for (const docId of docs) {
      const loaded = await this.load(B, docId);
      if (!loaded) continue;
      for (const key of blobKeysOf(loaded.doc)) blobKeys.add(key);
      loaded.doc.destroy();
    }
    const urlPrefix = `/api/workspaces/${A}/blobs/`;
    const rewrite = (value: unknown): unknown => {
      if (typeof value === 'string') {
        if (!value.includes(urlPrefix)) return value;
        const key = value.split(urlPrefix)[1]?.split(/[?#"]/)[0];
        if (key) blobKeys.add(decodeURIComponent(key));
        return value.split(urlPrefix).join(`/api/workspaces/${B}/blobs/`);
      }
      if (Array.isArray(value)) return value.map(rewrite);
      if (value && typeof value === 'object') {
        return Object.fromEntries(
          Object.entries(value).map(([k, v]) => [k, rewrite(v)])
        );
      }
      return value;
    };

    // icons of the new workspace point at its own files
    const icons = await this.loadOrEmpty(B, this.tableDocId(B, 'explorerIcon'));
    let logoKey: string | null = null;
    for (const row of tableRows(icons.doc) as Record<string, unknown>[]) {
      const next = rewrite(row.icon);
      if (stable(next) !== stable(row.icon)) {
        tableUpsert(icons.doc, String(row.id), { icon: next });
      }
      if (row.id === `folder:${folderId}`) {
        const url = (next as { url?: string } | null)?.url;
        const key = url
          ?.split(`/api/workspaces/${B}/blobs/`)[1]
          ?.split(/[?#]/)[0];
        if (key) logoKey = decodeURIComponent(key);
        // icons picked from a file are stored inline (data URL)
        const inline = url?.match(/^data:image\/[\w.+-]+;base64,(.+)$/);
        if (inline) {
          const bytes = Buffer.from(inline[1], 'base64');
          logoKey = createHash('sha256')
            .update(bytes)
            .digest('base64')
            .replace(/\+/g, '-')
            .replace(/\//g, '_');
          await this.blobs.put(B, logoKey, bytes);
        }
      }
    }
    await this.commit(icons);
    icons.doc.destroy();

    // ---- employees, their clock, agenda and ticket assignments
    const copyTable = async (
      table: string,
      keep: (row: Record<string, unknown>) => boolean
    ) => {
      const [from, to] = await Promise.all([
        this.loadOrEmpty(A, this.tableDocId(A, table)),
        this.loadOrEmpty(B, this.tableDocId(B, table)),
      ]);
      const copied: string[] = [];
      for (const row of tableRows(from.doc) as Record<string, unknown>[]) {
        if (!row.id || !keep(row)) continue;
        tableUpsert(
          to.doc,
          String(row.id),
          rewrite(row) as Record<string, unknown>
        );
        copied.push(String(row.id));
      }
      await this.commit(to);
      from.doc.destroy();
      to.doc.destroy();
      return copied;
    };
    const byEmployee = (row: Record<string, unknown>) =>
      employeeIds.has(String(row.employeeId ?? ''));
    const byDoc = (row: Record<string, unknown>) =>
      docs.has(String(row.docId ?? ''));
    const copied = {
      employees: await copyTable('employees', r =>
        employeeIds.has(String(r.id))
      ),
      employeeTimeEntries: await copyTable('employeeTimeEntries', byEmployee),
      employeeAgenda: await copyTable('employeeAgenda', byEmployee),
      employeeAgendaChecks: await copyTable('employeeAgendaChecks', byEmployee),
      pendencyAssignments: await copyTable('pendencyAssignments', byDoc),
      docCustomPropertyInfo: await copyTable(
        'docCustomPropertyInfo',
        () => true
      ),
    };

    let filesCopied = 0;
    const filesMissing: string[] = [];
    for (const key of blobKeys) {
      try {
        if (await this.blobs.head(B, key)) continue;
        const { body } = await this.blobs.get(A, key);
        if (!body) {
          filesMissing.push(key);
          continue;
        }
        await this.blobs.put(B, key, await streamToBuffer(body));
        filesCopied++;
      } catch (error) {
        filesMissing.push(key);
        this.logger.warn(`Blob ${key} not copied: ${(error as Error).message}`);
      }
    }

    // logo of the workspace = the icon of the brand folder
    if (logoKey && (await this.blobs.head(B, logoKey))) {
      await this.models.workspace.update(B, { avatarKey: logoKey });
      const rootB = await this.loadOrEmpty(B, B);
      rootB.doc.getMap<unknown>('meta').set('avatar', logoKey);
      await this.commit(rootB);
      rootB.doc.destroy();
    }

    // ---- members: the brand employees with an account
    const members: string[] = [];
    for (const userId of userIds) {
      try {
        await this.models.workspaceUser.set(
          B,
          userId,
          WorkspaceRole.Collaborator,
          {
            status: WorkspaceMemberStatus.Accepted,
          }
        );
        members.push(userId);
      } catch (error) {
        this.logger.warn(
          `Member ${userId} not added: ${(error as Error).message}`
        );
      }
    }

    // ---- out of the source workspace
    let removed: Record<string, number> | null = null;
    if (opts.removeFromSource) {
      removed = await this.removeBrand(A, folderId, docs, employeeIds);
    }

    return {
      dry_run: false,
      workspace_id: B,
      name,
      pages: docs.size,
      files_copied: filesCopied,
      files_missing: filesMissing,
      logo: logoKey,
      copied: Object.fromEntries(
        Object.entries(copied).map(([k, v]) => [k, v.length])
      ),
      members_added: members.length,
      removed_from_source: removed,
    };
  }

  /** Pages the split would take: the folder pages and their sub-pages. */
  private async collectDocs(A: string, rows: FolderRow[], folderId: string) {
    const tree = subtreeOf(rows, folderId);
    const root = await this.loadOrEmpty(A, A);
    const pages = pageEntries(root.doc);
    root.doc.destroy();
    const elsewhere = new Set(
      rows
        .filter(r => r.type === 'doc' && r.data && !tree.inside.has(r.id))
        .map(r => r.data)
    );
    const docs = new Set(
      [...tree.inside.values()]
        .filter(r => r.type === 'doc' && r.data)
        .map(r => r.data)
    );
    let next = [...docs];
    for (let depth = 0; depth < MAX_LINK_DEPTH && next.length; depth++) {
      const found: string[] = [];
      for (const docId of next) {
        const loaded = await this.load(A, docId);
        if (!loaded) continue;
        for (const linked of linkedPageIds(loaded.doc)) {
          if (docs.has(linked) || elsewhere.has(linked) || !pages.has(linked)) {
            continue;
          }
          docs.add(linked);
          found.push(linked);
        }
        loaded.doc.destroy();
      }
      next = found;
    }
    return docs;
  }

  /** Trashes the brand pages and takes its folder and employees out. */
  private async removeBrand(
    A: string,
    folderId: string,
    docs: Set<string>,
    employeeIds: Set<string>
  ) {
    const counts: Record<string, number> = {};
    const now = Date.now();
    const root = await this.loadOrEmpty(A, A);
    let trashed = 0;
    for (const page of pagesArray(root.doc).toArray()) {
      if (!(page instanceof Y.Map)) continue;
      if (!docs.has(String(page.get('id'))) || page.get('trash') === true) {
        continue;
      }
      page.set('trash', true);
      page.set('trashDate', now);
      trashed++;
    }
    await this.commit(root);
    root.doc.destroy();
    counts.pages_trashed = trashed;

    const folders = await this.loadOrEmpty(A, this.tableDocId(A, 'folders'));
    const all = folderRows(folders.doc);
    const tree = subtreeOf(all, folderId);
    // one sidebar divider next to the folder goes with it
    const top = all
      .filter(r => !r.parentId)
      .sort((a, b) => (a.index < b.index ? -1 : a.index > b.index ? 1 : 0));
    const at = top.findIndex(r => r.id === folderId);
    const divider =
      top[at + 1]?.type === 'divider'
        ? top[at + 1]
        : top[at - 1]?.type === 'divider'
          ? top[at - 1]
          : null;
    for (const id of [...tree.inside.keys(), folderId]) {
      tableDelete(folders.doc, id, 'id');
    }
    if (divider) tableDelete(folders.doc, divider.id, 'id');
    await this.commit(folders);
    folders.doc.destroy();
    counts.sidebar_rows_removed = tree.inside.size + 1;

    const drop = async (
      table: string,
      match: (row: Record<string, unknown>) => boolean
    ) => {
      const loaded = await this.loadOrEmpty(A, this.tableDocId(A, table));
      let n = 0;
      for (const row of tableRows(loaded.doc) as Record<string, unknown>[]) {
        if (!row.id || !match(row)) continue;
        tableDelete(loaded.doc, String(row.id), 'id');
        n++;
      }
      await this.commit(loaded);
      loaded.doc.destroy();
      counts[table] = n;
    };
    const byEmployee = (row: Record<string, unknown>) =>
      employeeIds.has(String(row.employeeId ?? ''));
    await drop('employees', r => employeeIds.has(String(r.id)));
    await drop('employeeTimeEntries', byEmployee);
    await drop('employeeAgenda', byEmployee);
    await drop('employeeAgendaChecks', byEmployee);
    await drop('pendencyAssignments', r => docs.has(String(r.docId ?? '')));
    return counts;
  }

  private async mergeTable(
    link: SharedFolderLink,
    table: string,
    keys: Set<string>,
    base: Record<string, string>,
    winnerIsA: boolean
  ) {
    const A = link.sourceWorkspaceId;
    const B = link.targetWorkspaceId;
    const [a, b] = await Promise.all([
      this.loadOrEmpty(A, this.tableDocId(A, table)),
      this.loadOrEmpty(B, this.tableDocId(B, table)),
    ]);
    try {
      const rowsA = rowMap(a.doc, keys);
      const rowsB = rowMap(b.doc, keys);
      const next = merge3(keys, rowsA, rowsB, base, winnerIsA, stable, {
        toA: (k, v) => writeRow(a.doc, k, v, rowsA.get(k)),
        toB: (k, v) => writeRow(b.doc, k, v, rowsB.get(k)),
        delA: k => tableDelete(a.doc, k, 'id'),
        delB: k => tableDelete(b.doc, k, 'id'),
      });
      await this.commit(a);
      await this.commit(b);
      return next;
    } finally {
      a.doc.destroy();
      b.doc.destroy();
    }
  }
}

// ------------------------------------------------------------ MCP tool ---

export function buildBrandSplitTools(ctx: {
  userId: string;
  workspaceId: string;
  readWrite: boolean;
  models: Models;
  sharedFolders: EclipsesSharedFolders;
}): WorkspaceMcpToolDefinition[] {
  if (!ctx.readWrite) return [];
  const { userId, workspaceId, models, sharedFolders } = ctx;
  return [
    {
      name: 'brand_split_to_workspace',
      title: 'Move Brand To Its Own Workspace',
      description:
        'Moves a top sidebar folder (a brand, e.g. "EclipSeBuxx") into a new workspace of its own, owned by the caller: same sidebar organization (sub-folders, pages, the sub-pages and pendência tickets they link, icons, properties, content), the files those pages use, the folder icon as the workspace logo, the brand employees (clock, agenda, ticket assignments) and their accounts as members. remove_from_source (default false) then moves those pages to the trash of this workspace and takes the folder, one sidebar divider next to it and the brand employees out of it. dry_run (default true) only reports what would be moved. Only the workspace owner.',
      inputSchema: {
        type: 'object',
        properties: {
          folder_id: {
            type: 'string',
            description:
              'Id of the top sidebar folder (node_id in get_workspace_structure).',
          },
          name: {
            type: 'string',
            description:
              'Name of the new workspace (default: the folder name).',
          },
          remove_from_source: { type: 'boolean' },
          dry_run: { type: 'boolean' },
        },
        required: ['folder_id'],
        additionalProperties: false,
      },
      execute: async args => {
        try {
          const owner = await models.workspaceUser.getOwner(workspaceId);
          if (owner?.id !== userId) {
            throw new Error('Only the workspace owner can move a brand');
          }
          const input = (args ?? {}) as {
            folder_id?: string;
            name?: string;
            remove_from_source?: boolean;
            dry_run?: boolean;
          };
          const report = await sharedFolders.splitFolder(
            workspaceId,
            String(input.folder_id ?? ''),
            userId,
            {
              name: input.name,
              dryRun: input.dry_run !== false,
              removeFromSource: input.remove_from_source === true,
            }
          );
          return { content: [{ type: 'text', text: JSON.stringify(report) }] };
        } catch (error) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: `brand_split_to_workspace failed: ${error instanceof Error ? error.message : 'unknown error'}`,
              },
            ],
          };
        }
      },
    },
  ];
}
