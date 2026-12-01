// EclipSes: "AI employees" — an AFFiNE account (no password, unreachable
// e-mail) registered as a workspace collaborator and as an employee row with
// `ai: true`, so what an AI agent writes through the MCP shows under its own
// name and the owner can talk to it by commenting on its employee page.
import { randomBytes } from 'node:crypto';

import { Prisma } from '@prisma/client';
import * as Y from 'yjs';

import { WorkspaceMemberStatus, WorkspaceRole } from '../../../models';
import { commentText } from './comment-content';
import type { EclipsesPendenciasContext } from './eclipses-tools-pendencias';
import { orderKeyBetween } from './fractional-indexing';
import {
  MEDIA_LIBRARY_TABLE,
  mediaFilePath,
  type MediaLibraryRow,
} from './media-library';
import type {
  WorkspaceMcpToolDefinition,
  WorkspaceMcpToolResult,
} from './provider';
import { tableRow, tableRows, tableUpsert } from './workspace-data';

type Args = Record<string, unknown>;

export type AiEmployeeRow = {
  id: string;
  name?: string;
  photo?: string;
  brand?: string;
  pageId?: string;
  listPageId?: string;
  userId?: string;
  archived?: boolean;
  ai?: boolean;
};

type FolderRow = {
  id: string;
  parentId?: string | null;
  type: string;
  data: string;
  index: string;
};

const EMPLOYEES_TABLE = 'employees';
const DEFAULT_CYCLE_START = 6;
const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5, 6];
const INBOX_LIMIT = 50;

export const AS_PROFILE_HINT =
  'AI agents: call ai_profiles_list once, then pass your profile as as_profile on every write so your work shows under your own name.';

export const asProfileSchema = {
  type: 'string',
  description:
    'AI profile (ID or name, from ai_profiles_list) to act as: the comment/assignment is written as that AI employee instead of the token owner. Only workspace owners and admins can use it.',
};

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

function text(value: unknown): WorkspaceMcpToolResult {
  return {
    content: [
      {
        type: 'text',
        text: typeof value === 'string' ? value : JSON.stringify(value),
      },
    ],
  };
}

function failure(message: string): WorkspaceMcpToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

function str(args: Args, key: string, required = true): string | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === '') {
    if (required) throw new Error(`"${key}" is required`);
    return undefined;
  }
  if (typeof value !== 'string') throw new Error(`"${key}" must be a string`);
  return value;
}

function nanoid(size = 21) {
  const alphabet =
    'useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict';
  const bytes = randomBytes(size);
  let id = '';
  for (let i = 0; i < size; i++) id += alphabet[bytes[i] & 63];
  return id;
}

const slugOf = (name: string) =>
  normalize(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24) || 'perfil';

export function describeAiProfile(row: AiEmployeeRow) {
  return {
    id: row.id,
    name: row.name ?? null,
    brand: row.brand ?? null,
    user_id: row.userId ?? null,
    page_id: row.pageId ?? null,
    photo: row.photo && !row.photo.startsWith('data:') ? row.photo : null,
    has_photo: !!row.photo,
  };
}

/**
 * Reads AI profiles and resolves the `as_profile` argument. Using a profile
 * requires the token user to be an owner or admin of the workspace.
 */
export function aiProfiles(ctx: EclipsesPendenciasContext) {
  const { userId, workspaceId, data, ac } = ctx;
  const employeesDoc = data.tableDocId(workspaceId, EMPLOYEES_TABLE);

  const employees = async () =>
    tableRows(
      await data.loadOrEmpty(workspaceId, employeesDoc)
    ) as AiEmployeeRow[];

  const list = async () =>
    (await employees()).filter(e => e.ai === true && !e.archived && e.name);

  const assertManager = async () => {
    const ok = await ac
      .user(userId)
      .workspace(workspaceId)
      .can('Workspace.Settings.Update');
    if (!ok) {
      throw new Error(
        'Only workspace owners and admins can create or act as AI profiles'
      );
    }
  };

  /** The AI employee named by `as_profile`, or null when not given. */
  const resolve = async (
    asProfile: string | undefined
  ): Promise<(AiEmployeeRow & { userId: string }) | null> => {
    if (!asProfile) return null;
    await assertManager();
    const all = await employees();
    const wanted = normalize(asProfile);
    const found =
      all.find(e => e.id === asProfile) ??
      all.find(e => !e.archived && normalize(e.name ?? '') === wanted);
    if (!found || found.ai !== true) {
      const names = all
        .filter(e => e.ai === true && !e.archived)
        .map(e => e.name)
        .filter(Boolean);
      throw new Error(
        `"${asProfile}" is not an AI profile. AI profiles: ${names.join(', ') || 'none (create one with ai_profile_create)'}`
      );
    }
    if (found.archived)
      throw new Error(`AI profile "${found.name}" is archived`);
    if (!found.userId) {
      throw new Error(`AI profile "${found.name}" has no linked account`);
    }
    return found as AiEmployeeRow & { userId: string };
  };

  return { employees, list, resolve, assertManager };
}

export function buildEclipsesAiTools(
  ctx: EclipsesPendenciasContext
): WorkspaceMcpToolDefinition[] {
  const { userId, workspaceId, data, ac, db, models, writer } = ctx;
  const tools: WorkspaceMcpToolDefinition[] = [];
  const profiles = aiProfiles(ctx);
  const tableDoc = (table: string) => data.tableDocId(workspaceId, table);

  const define = (
    name: string,
    title: string,
    description: string,
    properties: Record<string, unknown>,
    required: string[],
    handler: (args: Args) => Promise<unknown>,
    access: 'read' | 'write' = 'read'
  ) => {
    if (access !== 'read' && !ctx.readWrite) return;
    tools.push({
      name,
      title,
      description,
      inputSchema: {
        type: 'object',
        properties,
        required,
        additionalProperties: false,
      },
      execute: async (args, options) => {
        if (options.signal.aborted) return failure('Request aborted.');
        try {
          if (access === 'write') {
            await ac
              .user(userId)
              .workspace(workspaceId)
              .assert('Workspace.CreateDoc');
          }
          return text(await handler(args ?? {}));
        } catch (error) {
          return failure(
            `${name} failed: ${error instanceof Error ? error.message : 'unknown error'}`
          );
        }
      },
    });
  };

  /** Brand (top folder name) of the sidebar link of a page. */
  const brandOfPage = (folders: FolderRow[], docId: string) => {
    const byId = new Map(folders.map(f => [f.id, f]));
    const link = folders.find(f => f.type === 'doc' && f.data === docId);
    let brand: string | undefined;
    let current = link?.parentId ? byId.get(link.parentId) : undefined;
    const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      if (current.type === 'folder') brand = current.data;
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return { link, brand };
  };

  define(
    'ai_profiles_list',
    'List AI Profiles',
    `Lists the AI employee profiles of the workspace (employees with ai: true, each backed by its own AFFiNE account): id, name, brand, user_id, page_id and photo. ${AS_PROFILE_HINT} The owner talks to an AI profile by commenting on its page (page_id); read those messages with ai_inbox.`,
    {},
    [],
    async () => {
      const list = await profiles.list();
      return { profiles: list.map(describeAiProfile), count: list.length };
    }
  );

  define(
    'ai_profile_create',
    'Create AI Profile',
    `Creates an AI employee profile: a real account (no password, no deliverable e-mail) with this name and photo, added to the workspace as a collaborator, plus an employee in the brand's Funcionários with ai: true and its own employee page. If an AI profile with the same name already exists in the brand, returns it instead. Only workspace owners and admins. ${AS_PROFILE_HINT}`,
    {
      name: { type: 'string' },
      brand: {
        type: 'string',
        description:
          'Brand (top sidebar folder name, as used by the Funcionários tables), e.g. "EclipSe MM".',
      },
      photo_file_id: {
        type: 'string',
        description: 'A file of the media library (list_files) used as photo.',
      },
      photo_url: {
        type: 'string',
        description: 'An https image link (or data:image URL) used as photo.',
      },
    },
    ['name', 'brand'],
    async args => {
      await profiles.assertManager();
      const name = str(args, 'name')!
        .replace(/[\r\n]+/g, ' ')
        .trim();
      if (!name) throw new Error('"name" is required');
      const brandArg = str(args, 'brand')!.trim();

      // ---- brand: a top folder or a brand already used by employees
      const folders = tableRows(
        await data.loadOrEmpty(workspaceId, tableDoc('folders'))
      ) as FolderRow[];
      const all = await profiles.employees();
      const brands = [
        ...new Set([
          ...folders
            .filter(f => f.type === 'folder' && !f.parentId && f.data)
            .map(f => f.data),
          ...all.map(e => e.brand).filter((b): b is string => !!b),
        ]),
      ];
      const brand = brands.find(b => normalize(b) === normalize(brandArg));
      if (!brand) {
        throw new Error(
          `Brand "${brandArg}" not found. Brands: ${brands.join(', ')}`
        );
      }

      // ---- idempotent: same name in the same brand
      const existing = all.find(
        e =>
          e.ai === true &&
          !e.archived &&
          e.brand === brand &&
          normalize(e.name ?? '') === normalize(name)
      );
      if (existing) {
        return {
          success: true,
          already_existed: true,
          profile_id: existing.id,
          user_id: existing.userId ?? null,
          page_id: existing.pageId ?? null,
        };
      }

      // ---- photo
      let photo: string | undefined;
      const fileId = str(args, 'photo_file_id', false);
      const photoUrl = str(args, 'photo_url', false);
      if (fileId) {
        const row = tableRow(
          await data.loadOrEmpty(workspaceId, tableDoc(MEDIA_LIBRARY_TABLE)),
          fileId
        ) as MediaLibraryRow | null;
        if (!row) {
          throw new Error(`File ${fileId} not found in the media library`);
        }
        photo = ctx.link(mediaFilePath(workspaceId, row));
      } else if (photoUrl) {
        if (
          !/^https?:\/\//i.test(photoUrl) &&
          !/^data:image\/[a-z0-9.+-]+;base64,/i.test(photoUrl)
        ) {
          throw new Error(
            'photo_url must be an http(s) link or a data:image URL'
          );
        }
        photo = photoUrl;
      }

      // ---- account + membership (no invitation e-mail)
      const email = `ia-${slugOf(name)}-${randomBytes(9).toString('hex')}@eclipses.invalid`;
      const user = await models.user.create({
        email,
        name,
        registered: true,
        ...(photo && /^https?:\/\//i.test(photo) ? { avatarUrl: photo } : {}),
      });
      await models.workspaceUser.set(
        workspaceId,
        user.id,
        WorkspaceRole.Collaborator,
        { status: WorkspaceMemberStatus.Accepted, inviterId: userId }
      );

      // ---- the brand's Funcionários page (where the employee is listed)
      const properties = tableRows(
        await data.loadOrEmpty(workspaceId, tableDoc('docProperties'))
      ) as { id: string; eclipsesKind?: string }[];
      const listPage =
        properties
          .filter(p => p.eclipsesKind === 'employees')
          .map(p => ({ id: p.id, ...brandOfPage(folders, p.id) }))
          .find(p => p.brand === brand) ?? null;
      const listPageId =
        listPage?.id ??
        all.find(e => e.brand === brand && e.listPageId)?.listPageId;

      // ---- employee row
      const employeeId = nanoid();
      await data.mutate(
        workspaceId,
        tableDoc(EMPLOYEES_TABLE),
        userId,
        doc =>
          tableUpsert(doc, employeeId, {
            id: employeeId,
            name,
            photo,
            brand,
            listPageId,
            userId: user.id,
            cycleStartDay: DEFAULT_CYCLE_START,
            workDays: [...DEFAULT_WORK_DAYS],
            createdAt: Date.now(),
            ai: true,
          }),
        { create: true }
      );

      // ---- employee page (same as the app: kind, icon, sidebar link)
      const notes: string[] = [];
      let pageId: string | null = null;
      try {
        ({ docId: pageId } = await writer.createDoc(
          workspaceId,
          name,
          '',
          userId
        ));
        const page = pageId;
        await data.mutate(
          workspaceId,
          tableDoc('docProperties'),
          userId,
          doc =>
            tableUpsert(doc, page, {
              id: page,
              eclipsesKind: 'employee',
              eclipsesEmployeeId: employeeId,
            }),
          { create: true }
        );
        await data.mutate(workspaceId, tableDoc(EMPLOYEES_TABLE), userId, doc =>
          tableUpsert(doc, employeeId, { pageId: page })
        );
        if (photo) {
          const key = `doc:${page}`;
          await data.mutate(
            workspaceId,
            tableDoc('explorerIcon'),
            userId,
            doc =>
              tableUpsert(doc, key, {
                id: key,
                icon: { type: 'image', url: photo },
              }),
            { create: true }
          );
        }
        const link = listPage?.link;
        if (link?.parentId) {
          await data.mutate(workspaceId, tableDoc('folders'), userId, doc => {
            const siblings = (tableRows(doc) as FolderRow[])
              .filter(f => f.parentId === link.parentId)
              .map(f => f.index)
              .sort();
            const next = siblings.find(index => index > link.index) ?? null;
            let index: string;
            try {
              index = orderKeyBetween(link.index, next);
            } catch {
              index = orderKeyBetween(
                siblings[siblings.length - 1] ?? null,
                null
              );
            }
            const id = nanoid();
            tableUpsert(doc, id, {
              id,
              parentId: link.parentId,
              type: 'doc',
              data: page,
              index,
            });
          });
        } else {
          notes.push(
            `No "Funcionários" page found in the sidebar of ${brand}; the employee page was not linked in the sidebar.`
          );
        }
      } catch (error) {
        notes.push(
          `The employee page could not be created (${error instanceof Error ? error.message : 'unknown error'}); the app can create it later.`
        );
      }

      return {
        success: true,
        profile_id: employeeId,
        user_id: user.id,
        page_id: pageId,
        brand,
        list_page_id: listPageId ?? null,
        ...(notes.length ? { notes } : {}),
      };
    },
    'write'
  );

  define(
    'ai_inbox',
    'AI Inbox',
    `Comment threads an AI profile should answer: (a) every unresolved thread on the AI employee's own page whose last message is not from the AI, and (b) unresolved threads on any page where the AI was mentioned or already took part and whose last message is not from the AI. Newest activity first, up to ${INBOX_LIMIT} threads, each with doc id/title, comment_id and all messages (author, text, created_at). Answer with reply_comment (comment_id, as_profile). ${AS_PROFILE_HINT}`,
    {
      as_profile: {
        ...asProfileSchema,
        description: 'Your AI profile (ID or name).',
      },
    },
    ['as_profile'],
    async args => {
      const profile = (await profiles.resolve(str(args, 'as_profile')!))!;
      const aiUser = profile.userId;
      const pageId = profile.pageId ?? '';
      const pattern = `%${aiUser.replace(/[\\%_]/g, m => `\\${m}`)}%`;

      // threads touching the AI (own page, author, participant or mention)
      const hits = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT c.id FROM comments c
        WHERE c.workspace_id = ${workspaceId}
          AND c.deleted_at IS NULL AND c.resolved = false
          AND (c.doc_id = ${pageId} OR c.user_id = ${aiUser}
               OR c.content::text LIKE ${pattern})
        UNION
        SELECT r.comment_id AS id FROM replies r
        JOIN comments c ON c.id = r.comment_id
        WHERE r.workspace_id = ${workspaceId}
          AND r.deleted_at IS NULL AND c.deleted_at IS NULL
          AND c.resolved = false
          AND (r.user_id = ${aiUser} OR r.content::text LIKE ${pattern})
      `);
      if (!hits.length) return { as_profile: profile.id, threads: [] };

      const comments = await db.comment.findMany({
        where: { id: { in: hits.map(h => h.id) } },
        orderBy: { updatedAt: 'desc' },
        take: 500,
        select: {
          id: true,
          docId: true,
          userId: true,
          content: true,
          createdAt: true,
        },
      });
      const replies = await db.reply.findMany({
        where: {
          commentId: { in: comments.map(c => c.id) },
          deletedAt: null,
        },
        orderBy: { sid: 'asc' },
        select: {
          id: true,
          commentId: true,
          userId: true,
          content: true,
          createdAt: true,
        },
      });
      const repliesOf = new Map<string, typeof replies>();
      for (const reply of replies) {
        const items = repliesOf.get(reply.commentId) ?? [];
        items.push(reply);
        repliesOf.set(reply.commentId, items);
      }

      const pending = comments
        .map(comment => {
          const thread = [comment, ...(repliesOf.get(comment.id) ?? [])];
          return { comment, thread, last: thread[thread.length - 1] };
        })
        .filter(t => t.last.userId !== aiUser)
        .sort((a, b) => +b.last.createdAt - +a.last.createdAt);

      // only documents the token user can read
      const readable = new Map<string, boolean>();
      const threads: typeof pending = [];
      for (const t of pending) {
        if (threads.length >= INBOX_LIMIT) break;
        let ok = readable.get(t.comment.docId);
        if (ok === undefined) {
          ok = await ac
            .user(userId)
            .workspace(workspaceId)
            .doc(t.comment.docId)
            .can('Doc.Read');
          readable.set(t.comment.docId, ok);
        }
        if (ok) threads.push(t);
      }

      const users = await models.user.getPublicUsersMap(
        threads.flatMap(t => t.thread)
      );
      const titles = new Map<string, string>();
      const root = await data.loadOrEmpty(workspaceId, workspaceId);
      const pages = root.getMap<unknown>('meta').get('pages');
      if (pages instanceof Y.Array) {
        for (const page of pages.toArray()) {
          if (page instanceof Y.Map) {
            titles.set(String(page.get('id')), String(page.get('title') ?? ''));
          }
        }
      }

      return {
        as_profile: profile.id,
        ai_user_id: aiUser,
        threads: threads.map(({ comment, thread }) => ({
          doc_id: comment.docId,
          doc_title: titles.get(comment.docId) ?? null,
          on_own_page: comment.docId === pageId,
          comment_id: comment.id,
          preview:
            (comment.content as { preview?: string } | null)?.preview ?? '',
          messages: thread.map(m => ({
            id: m.id,
            author: users.get(m.userId)?.name ?? null,
            author_id: m.userId,
            from_ai: m.userId === aiUser,
            text: commentText(m.content),
            created_at: m.createdAt,
          })),
        })),
      };
    }
  );

  return tools;
}
