// EclipSes: access by brand. A workspace holds several brands as top-level
// sidebar folders ("EclipSe MM", "EclipSeBuxx"…). The pages of a brand are
// closed to workspace members (doc default role None) and opened, as Editor,
// to the employees of that brand only. Owners and admins keep access through
// their workspace role. Pages outside every brand ("Geral"…) stay as they are.
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaClient } from '@prisma/client';
import * as Y from 'yjs';

import { EventBus } from '../../../base';
import {
  type PermissionAccess,
  PermissionService,
} from '../../../core/permission';
import { DocRole, Models } from '../../../models';
import type { EmployeeRow } from './employees';
import type { WorkspaceMcpToolDefinition } from './provider';
import { tableRows, WorkspaceMcpData } from './workspace-data';

/** Marks the doc grants written by this sync (doc_grants.granted_by). */
export const BRAND_ACCESS_MARKER = 'eclipses:brand-access';

/** Top folders shared by every member (not a brand). */
const OPEN_FOLDERS = new Set(['geral']);

/** How deep linked pages (database rows) are followed from a brand page. */
const MAX_LINK_DEPTH = 4;
const MAX_BRAND_DOCS = 5000;
/** Full re-check even when nothing changed, to undo manual drift. */
const FORCE_EVERY_MS = 60 * 60 * 1000;
const REASON_LIMIT = 50;

type FolderRow = {
  id: string;
  parentId?: string | null;
  type: 'folder' | 'doc' | 'tag' | 'collection';
  data: string;
  index: string;
};

type Employee = EmployeeRow & { listPageId?: string };

type GrantRow = {
  docId: string;
  principalId: string;
  role: string;
  grantedBy: string | null;
};

export type BrandPlan = {
  brand: string;
  folderId: string;
  docIds: Set<string>;
  /** employees with a linked account (userId) */
  employees: { name: string; userId: string; ai: boolean }[];
};

export type BrandAccessReport = {
  workspace_id: string;
  dry_run: boolean;
  skipped?: string;
  brands: {
    brand: string;
    folder_id: string;
    docs: number;
    users: { user_id: string; name: string; ai: boolean; member: boolean }[];
  }[];
  changes: {
    policies_closed: number;
    grants_added: number;
    grants_upgraded: number;
    grants_removed: number;
    docs_released: number;
  };
  grants: { doc_id: string; user_id: string; action: string }[];
  /** creators keep the Owner role of their pages, even outside their brand */
  owner_grants_kept: { doc_id: string; user_id: string }[];
  conflicts: { doc_id: string; brands: string[] }[];
};

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

const ROLE_RANK: Record<string, number> = {
  reader: 1,
  commenter: 2,
  editor: 3,
  manager: 4,
  owner: 5,
};

function pageIdsOf(root: Y.Doc) {
  const ids = new Set<string>();
  const pages = root.getMap<unknown>('meta').get('pages');
  if (pages instanceof Y.Array) {
    for (const page of pages.toArray()) {
      if (page instanceof Y.Map) ids.add(String(page.get('id')));
    }
  }
  return ids;
}

/** Pages linked from the rows of every database block of a page. */
export function databaseRowLinks(doc: Y.Doc): string[] {
  const blocks = doc.getMap<unknown>('blocks');
  const links: string[] = [];
  for (const block of blocks.values()) {
    if (!(block instanceof Y.Map)) continue;
    if (block.get('sys:flavour') !== 'affine:database') continue;
    const children = block.get('sys:children');
    if (!(children instanceof Y.Array)) continue;
    for (const rowId of children.toArray()) {
      const row = blocks.get(String(rowId));
      if (!(row instanceof Y.Map)) continue;
      const text = row.get('prop:text');
      if (!(text instanceof Y.Text)) continue;
      for (const op of text.toDelta() as {
        attributes?: { reference?: { pageId?: string } };
      }[]) {
        const pageId = op.attributes?.reference?.pageId;
        if (typeof pageId === 'string' && pageId) links.push(pageId);
      }
    }
  }
  return links;
}

@Injectable()
export class EclipsesBrandAccess {
  private readonly logger = new Logger(EclipsesBrandAccess.name);
  private readonly running = new Map<string, Promise<BrandAccessReport>>();
  private readonly fingerprints = new Map<
    string,
    { key: string; at: number }
  >();
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly data: WorkspaceMcpData,
    private readonly db: PrismaClient,
    private readonly models: Models,
    private readonly permission: PermissionService,
    private readonly event: EventBus
  ) {}

  // ------------------------------------------------------------ planning ---

  /** Brands, their pages and their employees, from the workspace data. */
  async plan(workspaceId: string) {
    const [root, foldersDoc, employeesDoc] = await Promise.all([
      this.data.load(workspaceId, workspaceId),
      this.data.load(workspaceId, this.data.tableDocId(workspaceId, 'folders')),
      this.data.load(
        workspaceId,
        this.data.tableDocId(workspaceId, 'employees')
      ),
    ]);
    if (!root || !foldersDoc || !employeesDoc) return null;

    const pages = pageIdsOf(root);
    const folders = tableRows(foldersDoc) as FolderRow[];
    const employees = (tableRows(employeesDoc) as Employee[]).filter(
      e => !e.archived && e.brand
    );

    const brands: BrandPlan[] = [];
    for (const folder of folders) {
      if (folder.type !== 'folder' || folder.parentId || !folder.data) continue;
      // every top folder is a brand, except the shared "Geral"; a brand
      // without employees is closed to all members (owner/admins only)
      if (OPEN_FOLDERS.has(normalize(folder.data))) continue;
      const team = employees.filter(
        e => normalize(e.brand!) === normalize(folder.data)
      );
      const docIds = new Set<string>();

      // the folder subtree
      const seenFolders = new Set<string>();
      const walk = (parentId: string) => {
        if (seenFolders.has(parentId)) return;
        seenFolders.add(parentId);
        for (const row of folders) {
          if (row.parentId !== parentId) continue;
          if (row.type === 'folder') walk(row.id);
          else if (row.type === 'doc' && row.data && pages.has(row.data)) {
            docIds.add(row.data);
          }
        }
      };
      walk(folder.id);

      // employee pages of the brand
      for (const employee of team) {
        for (const id of [employee.pageId, employee.listPageId]) {
          if (id && pages.has(id)) docIds.add(id);
        }
      }

      // pages linked from database rows (pendência tickets, row pages…)
      let frontier = [...docIds];
      for (
        let depth = 0;
        depth < MAX_LINK_DEPTH &&
        frontier.length &&
        docIds.size < MAX_BRAND_DOCS;
        depth++
      ) {
        const next: string[] = [];
        for (const docId of frontier) {
          const doc = await this.data.load(workspaceId, docId);
          if (!doc) continue;
          for (const linked of databaseRowLinks(doc)) {
            if (!pages.has(linked) || docIds.has(linked)) continue;
            if (docIds.size >= MAX_BRAND_DOCS) break;
            docIds.add(linked);
            next.push(linked);
          }
          doc.destroy();
        }
        frontier = next;
      }

      brands.push({
        brand: folder.data,
        folderId: folder.id,
        docIds,
        employees: team
          .filter((e): e is Employee & { userId: string } => !!e.userId)
          .map(e => ({
            name: e.name ?? '',
            userId: e.userId,
            ai: e.ai === true,
          })),
      });
    }
    root.destroy();
    foldersDoc.destroy();
    employeesDoc.destroy();
    return brands;
  }

  // ------------------------------------------------------------- syncing ---

  /**
   * Applies the brand access of a workspace. Idempotent: only differences are
   * written. With `dryRun` nothing is written and the report says what would
   * change.
   */
  sync(
    workspaceId: string,
    options: { dryRun?: boolean; force?: boolean } = {}
  ): Promise<BrandAccessReport> {
    const key = `${workspaceId}:${options.dryRun ? 'dry' : 'apply'}`;
    const current = this.running.get(key);
    if (current) return current;
    const promise = this.syncNow(workspaceId, options).finally(() =>
      this.running.delete(key)
    );
    this.running.set(key, promise);
    return promise;
  }

  /** Runs a sync shortly (debounced), e.g. after a page or profile is created. */
  schedule(workspaceId: string, delayMs = 5000) {
    clearTimeout(this.timers.get(workspaceId));
    this.timers.set(
      workspaceId,
      setTimeout(() => {
        this.timers.delete(workspaceId);
        this.sync(workspaceId, { force: true }).catch(error =>
          this.logger.error(
            `Brand access sync failed for ${workspaceId}`,
            error as Error
          )
        );
      }, delayMs)
    );
  }

  private async fingerprint(workspaceId: string) {
    const rows = await this.db.$queryRaw<{ key: string | null }[]>`
      SELECT concat_ws('|',
        (SELECT max(updated_at)::text FROM snapshots WHERE workspace_id = ${workspaceId}),
        (SELECT max(created_at)::text FROM updates WHERE workspace_id = ${workspaceId}),
        (SELECT count(*)::text FROM updates WHERE workspace_id = ${workspaceId}),
        (SELECT string_agg(user_id || ':' || role, ',' ORDER BY user_id)
           FROM workspace_members
          WHERE workspace_id = ${workspaceId} AND state = 'active')
      ) AS key
    `;
    return rows[0]?.key ?? '';
  }

  private async syncNow(
    workspaceId: string,
    { dryRun = false, force = false }: { dryRun?: boolean; force?: boolean }
  ): Promise<BrandAccessReport> {
    const report: BrandAccessReport = {
      workspace_id: workspaceId,
      dry_run: dryRun,
      brands: [],
      changes: {
        policies_closed: 0,
        grants_added: 0,
        grants_upgraded: 0,
        grants_removed: 0,
        docs_released: 0,
      },
      grants: [],
      owner_grants_kept: [],
      conflicts: [],
    };

    const fingerprint = await this.fingerprint(workspaceId);
    const last = this.fingerprints.get(workspaceId);
    if (
      !dryRun &&
      !force &&
      last &&
      last.key === fingerprint &&
      Date.now() - last.at < FORCE_EVERY_MS
    ) {
      report.skipped = 'unchanged';
      return report;
    }

    const brands = await this.plan(workspaceId);
    if (!brands) {
      // the sidebar or the employees table could not be read: change nothing
      report.skipped = 'no folders or employees table';
      return report;
    }

    const members = new Map(
      (
        await this.db.workspaceMember.findMany({
          where: { workspaceId, state: 'active' },
          select: { userId: true, role: true },
        })
      ).map(m => [m.userId, m.role])
    );
    const isManager = (userId: string) => {
      const role = members.get(userId);
      return role === 'owner' || role === 'admin';
    };

    // desired: doc -> users with Editor
    const desired = new Map<string, Set<string>>();
    const docBrands = new Map<string, string[]>();
    for (const brand of brands) {
      report.brands.push({
        brand: brand.brand,
        folder_id: brand.folderId,
        docs: brand.docIds.size,
        users: brand.employees.map(e => ({
          user_id: e.userId,
          name: e.name,
          ai: e.ai,
          member: members.has(e.userId),
        })),
      });
      const users = brand.employees
        .map(e => e.userId)
        .filter(id => members.has(id) && !isManager(id));
      for (const docId of brand.docIds) {
        const set = desired.get(docId) ?? new Set<string>();
        users.forEach(id => set.add(id));
        desired.set(docId, set);
        docBrands.set(docId, [...(docBrands.get(docId) ?? []), brand.brand]);
      }
    }
    for (const [docId, names] of docBrands) {
      if (names.length > 1)
        report.conflicts.push({ doc_id: docId, brands: names });
    }

    const [policies, grants] = await Promise.all([
      this.db.docAccessPolicy.findMany({
        where: { workspaceId },
        select: { docId: true, memberDefaultRole: true },
      }),
      this.db.docGrant.findMany({
        where: { workspaceId, principalType: 'user' },
        select: { docId: true, principalId: true, role: true, grantedBy: true },
      }) as Promise<GrantRow[]>,
    ]);
    const policyOf = new Map(policies.map(p => [p.docId, p.memberDefaultRole]));
    const grantsOf = new Map<string, GrantRow[]>();
    for (const grant of grants) {
      const list = grantsOf.get(grant.docId) ?? [];
      list.push(grant);
      grantsOf.set(grant.docId, list);
    }

    const changedDocs = new Set<string>();
    const note = (docId: string, userId: string, action: string) => {
      changedDocs.add(docId);
      if (report.grants.length < REASON_LIMIT * 4) {
        report.grants.push({ doc_id: docId, user_id: userId, action });
      }
    };

    // ---- brand pages
    for (const [docId, users] of desired) {
      if (policyOf.get(docId) !== 'none') {
        report.changes.policies_closed++;
        changedDocs.add(docId);
        if (!dryRun) {
          await this.models.docAccessPolicy.upsert(workspaceId, docId, {
            defaultRole: DocRole.None,
          });
        }
      }
      const existing = new Map(
        (grantsOf.get(docId) ?? []).map(g => [g.principalId, g])
      );
      for (const userId of users) {
        const grant = existing.get(userId);
        if (!grant) {
          report.changes.grants_added++;
          note(docId, userId, 'add');
          if (!dryRun) await this.grantEditor(workspaceId, docId, userId);
        } else if ((ROLE_RANK[grant.role] ?? 0) < ROLE_RANK.editor) {
          report.changes.grants_upgraded++;
          note(docId, userId, 'upgrade');
          if (!dryRun) await this.grantEditor(workspaceId, docId, userId);
        }
      }
      for (const grant of existing.values()) {
        if (users.has(grant.principalId) || isManager(grant.principalId)) {
          continue;
        }
        if (grant.role === 'owner') {
          if (
            members.has(grant.principalId) &&
            report.owner_grants_kept.length < REASON_LIMIT
          ) {
            report.owner_grants_kept.push({
              doc_id: docId,
              user_id: grant.principalId,
            });
          }
          continue;
        }
        report.changes.grants_removed++;
        note(docId, grant.principalId, 'remove');
        if (!dryRun) {
          await this.models.docUser.delete(
            workspaceId,
            docId,
            grant.principalId
          );
        }
      }
    }

    // ---- pages that left every brand: open them again
    const released = new Set<string>();
    for (const grant of grants) {
      if (grant.grantedBy !== BRAND_ACCESS_MARKER) continue;
      if (desired.has(grant.docId)) continue;
      released.add(grant.docId);
      note(grant.docId, grant.principalId, 'release');
      if (!dryRun) {
        await this.models.docUser.delete(
          workspaceId,
          grant.docId,
          grant.principalId
        );
      }
    }
    for (const docId of released) {
      report.changes.docs_released++;
      if (!dryRun && policyOf.get(docId) === 'none') {
        // back to the workspace default (as before the brand closed it)
        await this.db.docAccessPolicy.update({
          where: { workspaceId_docId: { workspaceId, docId } },
          data: { memberDefaultRole: null },
        });
      }
    }

    if (!dryRun) {
      for (const docId of changedDocs) {
        this.event.emit('doc.grants.changed', { workspaceId, docId });
      }
      // writes above do not touch the documents, so the fingerprint holds
      this.fingerprints.set(workspaceId, { key: fingerprint, at: Date.now() });
      if (changedDocs.size) {
        this.logger.log(
          `Brand access of ${workspaceId}: ${JSON.stringify(report.changes)}`
        );
      }
    }
    return report;
  }

  private async grantEditor(
    workspaceId: string,
    docId: string,
    userId: string
  ) {
    await this.db.docGrant.upsert({
      where: {
        workspaceId_docId_principalType_principalId: {
          workspaceId,
          docId,
          principalType: 'user',
          principalId: userId,
        },
      },
      update: { role: 'editor', grantedBy: BRAND_ACCESS_MARKER },
      create: {
        workspaceId,
        docId,
        principalType: 'user',
        principalId: userId,
        role: 'editor',
        grantedBy: BRAND_ACCESS_MARKER,
      },
    });
  }

  // ----------------------------------------------------------- automatic ---

  /** Workspaces with an employees table (the ones that can have brands). */
  private async brandWorkspaces() {
    const rows = await this.db.$queryRaw<{ workspaceId: string }[]>`
      SELECT DISTINCT workspace_id AS "workspaceId" FROM snapshots
       WHERE guid LIKE 'db$%$employees'
      UNION
      SELECT DISTINCT workspace_id AS "workspaceId" FROM updates
       WHERE guid LIKE 'db$%$employees'
    `;
    return rows.map(r => r.workspaceId);
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  async syncAll() {
    let workspaces: string[];
    try {
      workspaces = await this.brandWorkspaces();
    } catch (error) {
      this.logger.error(
        'Brand access: listing workspaces failed',
        error as Error
      );
      return;
    }
    for (const workspaceId of workspaces) {
      try {
        await this.sync(workspaceId);
      } catch (error) {
        this.logger.error(
          `Brand access sync failed for ${workspaceId}`,
          error as Error
        );
      }
    }
  }

  // ------------------------------------------------------------- reading ---

  /**
   * Pages of the workspace the user cannot read (closed by a doc policy), so
   * the app can leave them out of the sidebar, lists and search.
   */
  async hiddenDocIds(workspaceId: string, userId: string) {
    const closed = await this.db.docAccessPolicy.findMany({
      where: { workspaceId, memberDefaultRole: 'none' },
      select: { docId: true },
    });
    if (!closed.length) return [];
    const readable = await this.permission.filterReadableDocs({
      userId,
      workspaceId,
      docs: closed,
    });
    const ok = new Set(readable.map(d => d.docId));
    return closed.map(d => d.docId).filter(id => !ok.has(id));
  }
}

// ------------------------------------------------------------- MCP tool ---

export function buildBrandAccessTools(ctx: {
  userId: string;
  workspaceId: string;
  readWrite: boolean;
  ac: PermissionAccess;
  brandAccess: EclipsesBrandAccess;
}): WorkspaceMcpToolDefinition[] {
  if (!ctx.readWrite) return [];
  const { userId, workspaceId, ac, brandAccess } = ctx;
  return [
    {
      name: 'brand_access_sync',
      title: 'Sync Brand Access',
      description:
        'Access by brand: the pages of each brand (every top sidebar folder except "Geral"; its whole subtree, the pages linked from database rows on those pages such as pendência tickets, and the employee pages) are closed to workspace members and opened as Editor to the employees of that brand with a linked account (AI profiles included). Owners and admins keep access to everything; pages outside every brand (e.g. "Geral") stay open; a brand without employees is visible only to owners and admins. Runs by itself every 5 minutes and after pendencia_create / ai_profile_create. dry_run (default true) only reports what would change: per-brand page counts, the users of each brand and the grants to add/upgrade/remove. Only workspace owners and admins.',
      inputSchema: {
        type: 'object',
        properties: {
          dry_run: {
            type: 'boolean',
            description: 'Only report the changes (default true).',
          },
        },
        required: [],
        additionalProperties: false,
      },
      execute: async (args, options) => {
        if (options.signal.aborted) {
          return {
            isError: true,
            content: [{ type: 'text', text: 'Request aborted.' }],
          };
        }
        try {
          await ac
            .user(userId)
            .workspace(workspaceId)
            .assert('Workspace.Settings.Update');
          const dryRun = (args ?? {}).dry_run !== false;
          const report = await brandAccess.sync(workspaceId, {
            dryRun,
            force: true,
          });
          return {
            content: [{ type: 'text', text: JSON.stringify(report) }],
          };
        } catch (error) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: `brand_access_sync failed: ${error instanceof Error ? error.message : 'unknown error'}`,
              },
            ],
          };
        }
      },
    },
  ];
}
