// EclipSes: MCP tools that reach everything the client stores in a workspace:
// the sidebar tree (folders, links, order), icons, tags, trash, document
// properties, the workspace name, the workspace DB tables and raw Yjs documents.
import { randomBytes } from 'node:crypto';

import type { PrismaClient } from '@prisma/client';
import * as Y from 'yjs';

import type { PermissionAccess } from '../../../core/permission';
import { orderKeyBetween } from './fractional-indexing';
import type {
  WorkspaceMcpToolDefinition,
  WorkspaceMcpToolResult,
} from './provider';
import {
  applyRawOperation,
  docToJSON,
  type JsonValue,
  parseChildIcon,
  type RawPatchOperation,
  tableDelete,
  tableRow,
  tableRows,
  tableUpsert,
  toShared,
  WORKSPACE_TABLE_KEYS,
  type WorkspaceMcpData,
} from './workspace-data';

export type EclipsesToolContext = {
  userId: string;
  workspaceId: string;
  readWrite: boolean;
  ac: PermissionAccess;
  data: WorkspaceMcpData;
  db: PrismaClient;
};

type Args = Record<string, unknown>;
type FolderRow = {
  id: string;
  parentId?: string | null;
  // EclipSes: 'divider' is a line between top-level folders and
  // 'sidebar-layout' the marker that dividers are stored (sidebar config mode)
  type: 'folder' | 'doc' | 'tag' | 'collection' | 'divider' | 'sidebar-layout';
  data: string;
  index: string;
};
type TagOption = {
  id: string;
  value: string;
  color: string;
  createDate?: number;
  updateDate?: number;
};

const TAG_COLORS = [
  'red',
  'teal',
  'blue',
  'yellow',
  'pink',
  'white',
  'gray',
  'orange',
  'purple',
  'green',
];
const MAX_IMAGE_ICON_CHARS = 400_000;
const ICON_TARGETS = ['doc', 'folder', 'tag', 'collection'];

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

function byIndex(a: FolderRow, b: FolderRow) {
  return a.index < b.index ? -1 : a.index > b.index ? 1 : 0;
}

/** An order key for a node placed among `siblings`. Appends when no anchor is given. */
function placeIndex(
  siblings: FolderRow[],
  position: { before_id?: string; after_id?: string; first?: boolean }
) {
  const sorted = [...siblings].sort(byIndex);
  let prev: string | null = null;
  let next: string | null = null;
  if (position.before_id) {
    const i = sorted.findIndex(row => row.id === position.before_id);
    if (i === -1) throw new Error('before_id is not a sibling in that parent');
    next = sorted[i].index;
    prev = i > 0 ? sorted[i - 1].index : null;
  } else if (position.after_id) {
    const i = sorted.findIndex(row => row.id === position.after_id);
    if (i === -1) throw new Error('after_id is not a sibling in that parent');
    prev = sorted[i].index;
    next = sorted[i + 1]?.index ?? null;
  } else if (position.first) {
    next = sorted[0]?.index ?? null;
  } else {
    prev = sorted[sorted.length - 1]?.index ?? null;
  }
  try {
    return orderKeyBetween(prev, next);
  } catch {
    // neighbours with equal or legacy keys: fall back to one end
    try {
      return orderKeyBetween(prev, null);
    } catch {
      return orderKeyBetween(null, null);
    }
  }
}

function normalizeIcon(raw: unknown): Record<string, unknown> | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object') throw new Error('"icon" must be an object');
  const icon = raw as Record<string, unknown>;
  if (icon.type === 'emoji') {
    if (typeof icon.unicode !== 'string' || !icon.unicode) {
      throw new Error('emoji icon needs "unicode"');
    }
    return { type: 'emoji', unicode: icon.unicode };
  }
  if (icon.type === 'affine-icon') {
    if (typeof icon.name !== 'string' || !icon.name) {
      throw new Error('affine-icon needs "name" (for example "Folder")');
    }
    return {
      type: 'affine-icon',
      name: icon.name,
      color: typeof icon.color === 'string' ? icon.color : '',
    };
  }
  if (icon.type === 'image') {
    const url = icon.url;
    if (
      typeof url !== 'string' ||
      !/^data:image\/[a-z0-9.+-]+;base64,/i.test(url)
    ) {
      throw new Error(
        'image icon needs "url" as a data URL (data:image/png;base64,...)'
      );
    }
    if (url.length > MAX_IMAGE_ICON_CHARS) {
      throw new Error(
        `image icon is too large (${url.length} characters, limit ${MAX_IMAGE_ICON_CHARS}). Use a square image of about 96px.`
      );
    }
    return { type: 'image', url };
  }
  throw new Error('icon.type must be "emoji", "affine-icon" or "image"');
}

function describeIcon(icon: unknown) {
  if (!icon || typeof icon !== 'object') return undefined;
  const value = icon as Record<string, unknown>;
  if (value.type === 'emoji') return { type: 'emoji', unicode: value.unicode };
  if (value.type === 'affine-icon') {
    return { type: 'affine-icon', name: value.name, color: value.color };
  }
  if (value.type === 'image') return { type: 'image' };
  return { type: value.type };
}

function tagColor(color: string | undefined) {
  if (!color) return 'var(--affine-tag-blue)';
  if (color.startsWith('var(')) return color;
  const name = color.toLowerCase();
  if (!TAG_COLORS.includes(name)) {
    throw new Error(`color must be one of: ${TAG_COLORS.join(', ')}`);
  }
  return `var(--affine-tag-${name})`;
}

function metaOf(doc: Y.Doc) {
  return doc.getMap<unknown>('meta');
}

function pagesOf(doc: Y.Doc): Y.Map<unknown>[] {
  const pages = metaOf(doc).get('pages');
  if (!(pages instanceof Y.Array)) return [];
  return pages.toArray().filter((p): p is Y.Map<unknown> => p instanceof Y.Map);
}

function pageOf(doc: Y.Doc, docId: string) {
  const page = pagesOf(doc).find(p => p.get('id') === docId);
  if (!page) throw new Error(`Document ${docId} not found in this workspace`);
  return page;
}

function tagOptionsOf(doc: Y.Doc): TagOption[] {
  const properties = metaOf(doc).get('properties');
  const json = (
    properties instanceof Y.Map ? properties.toJSON() : (properties ?? {})
  ) as { tags?: { options?: TagOption[] } };
  return json.tags?.options ?? [];
}

function writeTagOptions(doc: Y.Doc, options: TagOption[]) {
  const meta = metaOf(doc);
  let properties = meta.get('properties');
  if (!(properties instanceof Y.Map)) {
    properties = new Y.Map<unknown>();
    meta.set('properties', properties);
  }
  const tags = new Y.Map<unknown>();
  tags.set('options', toShared(options as unknown as JsonValue));
  (properties as Y.Map<unknown>).set('tags', tags);
}

export function buildEclipsesTools(
  ctx: EclipsesToolContext
): WorkspaceMcpToolDefinition[] {
  const { userId, workspaceId, data, ac, db } = ctx;
  const foldersDoc = data.tableDocId(workspaceId, 'folders');
  const iconsDoc = data.tableDocId(workspaceId, 'explorerIcon');
  const propertiesDoc = data.tableDocId(workspaceId, 'docProperties');

  const tools: WorkspaceMcpToolDefinition[] = [];

  const define = (
    name: string,
    title: string,
    description: string,
    properties: Record<string, unknown>,
    required: string[],
    handler: (args: Args) => Promise<unknown>,
    access: 'read' | 'write' | 'admin' = 'read'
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
          } else if (access === 'admin') {
            await ac
              .user(userId)
              .workspace(workspaceId)
              .assert('Workspace.Settings.Update');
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

  const loadFolders = async () =>
    tableRows(await data.loadOrEmpty(workspaceId, foldersDoc)) as FolderRow[];

  const position = {
    before_id: {
      type: 'string',
      description: 'Place it right before this sibling node ID.',
    },
    after_id: {
      type: 'string',
      description: 'Place it right after this sibling node ID.',
    },
    first: {
      type: 'boolean',
      description: 'Place it first. Without any position it goes last.',
    },
  };
  const positionOf = (args: Args) => ({
    before_id: str(args, 'before_id', false),
    after_id: str(args, 'after_id', false),
    first: args.first === true,
  });
  const iconSchema = {
    type: ['object', 'null'],
    description:
      'Icon to set, or null to remove it. One of: {"type":"emoji","unicode":"📁"}, {"type":"affine-icon","name":"Folder","color":"#1e96eb"}, {"type":"image","url":"data:image/png;base64,..."} (square image of about 96px).',
  };

  // ---------------------------------------------------------------- read ---

  define(
    'get_workspace_structure',
    'Get Workspace Structure',
    'Returns the workspace name, the sidebar tree (folders with their order, nested folders and the documents, tags or collections linked in each one, plus the lines between top-level folders as type "divider"), every icon that was set (and, as "child_icon", the default icon of the sub-pages of a page — set_child_icon), the tags and the documents with their title, tags and trash state. Start here to learn the IDs used by the other tools.',
    {},
    [],
    async () => {
      const root = await data.loadOrEmpty(workspaceId, workspaceId);
      const pages = pagesOf(root).map(
        p => p.toJSON() as Record<string, unknown>
      );
      const titles = new Map(
        pages.map(p => [String(p.id), String(p.title ?? '')])
      );
      const tags = tagOptionsOf(root);
      const tagNames = new Map(tags.map(t => [t.id, t.value]));
      const icons = new Map(
        tableRows(await data.loadOrEmpty(workspaceId, iconsDoc)).map(row => [
          String(row.id),
          describeIcon(row.icon),
        ])
      );
      const rows = await loadFolders();
      // EclipSes: default sub-page icon of each page (set_child_icon)
      const childIcons = new Map<string, unknown>();
      for (const row of tableRows(
        await data.loadOrEmpty(workspaceId, propertiesDoc)
      )) {
        const icon = parseChildIcon(row.eclipsesChildIcon);
        if (icon) childIcons.set(String(row.id), describeIcon(icon));
      }

      const build = (parentId: string | null): unknown[] =>
        rows
          .filter(
            row =>
              (row.parentId ?? null) === parentId &&
              row.type !== 'sidebar-layout'
          )
          .sort(byIndex)
          .map(row =>
            // EclipSes: a line between top-level folders (sidebar config mode)
            row.type === 'divider'
              ? { node_id: row.id, type: 'divider' }
              : row.type === 'folder'
                ? {
                    node_id: row.id,
                    type: 'folder',
                    name: row.data,
                    icon: icons.get(`folder:${row.id}`),
                    children: build(row.id),
                  }
                : {
                    node_id: row.id,
                    type: row.type,
                    target_id: row.data,
                    name:
                      row.type === 'doc'
                        ? titles.get(row.data)
                        : row.type === 'tag'
                          ? tagNames.get(row.data)
                          : undefined,
                    icon: icons.get(`${row.type}:${row.data}`),
                    ...(row.type === 'doc' && childIcons.has(row.data)
                      ? { child_icon: childIcons.get(row.data) }
                      : {}),
                  }
          );

      return {
        workspace: { id: workspaceId, name: metaOf(root).get('name') ?? null },
        folders: build(null),
        tags: tags.map(t => ({
          tag_id: t.id,
          name: t.value,
          color: t.color,
          icon: icons.get(`tag:${t.id}`),
        })),
        documents: pages.map(p => ({
          doc_id: p.id,
          title: p.title ?? '',
          tags: p.tags ?? [],
          trash: p.trash === true,
          icon: icons.get(`doc:${p.id}`),
          ...(childIcons.has(String(p.id))
            ? { child_icon: childIcons.get(String(p.id)) }
            : {}),
        })),
      };
    }
  );

  define(
    'table_rows',
    'List Workspace Table Rows',
    `Lists the rows of a workspace data table. Known tables: ${Object.keys(WORKSPACE_TABLE_KEYS).join(', ')}. "folders" holds the sidebar tree, "explorerIcon" the icons (id is "<doc|folder|tag|collection>:<id>"), "docProperties" the per-document properties.`,
    { table: { type: 'string' } },
    ['table'],
    async args => {
      const table = str(args, 'table')!;
      const rows = tableRows(
        await data.loadOrEmpty(workspaceId, data.tableDocId(workspaceId, table))
      );
      return {
        table,
        rows: rows.map(row =>
          table === 'explorerIcon'
            ? { ...row, icon: describeIcon(row.icon) }
            : row
        ),
      };
    }
  );

  define(
    'raw_list_docs',
    'List Raw Documents',
    'Lists every stored Yjs document of the workspace with its size: pages, the workspace root document (ID equal to the workspace ID) and the data tables ("db$<workspace>$<table>"). Use with raw_get_doc and raw_patch_doc.',
    {},
    [],
    async () => {
      const rows = await db.snapshot.findMany({
        where: { workspaceId },
        select: { id: true, size: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
      });
      return {
        docs: rows.map(row => ({
          doc_id: row.id,
          bytes: row.size === null ? null : Number(row.size),
          updated_at: row.updatedAt.toISOString(),
        })),
      };
    }
  );

  define(
    'raw_get_doc',
    'Read Raw Document',
    'Returns a stored Yjs document as JSON (every top-level shared type). Use "path" to return only one branch, for example ["meta","pages"] on the root document or ["blocks"] on a page. Long results are cut at max_chars.',
    {
      doc_id: { type: 'string' },
      path: {
        type: 'array',
        items: { type: ['string', 'number'] },
        description: 'Keys and array indexes to walk from the top level.',
      },
      max_chars: { type: 'integer', minimum: 1000, maximum: 200000 },
    },
    ['doc_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      const doc = await data.load(workspaceId, docId);
      if (!doc) throw new Error(`Document ${docId} not found`);
      let value: unknown = docToJSON(doc);
      for (const segment of (args.path as (string | number)[] | undefined) ??
        []) {
        if (value === null || typeof value !== 'object') {
          throw new Error(`path segment "${segment}" not found`);
        }
        value = (value as Record<string, unknown>)[String(segment)];
        if (value === undefined) {
          throw new Error(`path segment "${segment}" not found`);
        }
      }
      const json = JSON.stringify(value);
      const max = typeof args.max_chars === 'number' ? args.max_chars : 40000;
      return json.length > max
        ? `${json.slice(0, max)}\n[cut: ${json.length} characters in total; use "path" to narrow it]`
        : json;
    }
  );

  // ------------------------------------------------------------- folders ---

  define(
    'create_folder',
    'Create Folder',
    'Creates a folder in the sidebar, at the top level or inside another folder, at a chosen position, optionally with an icon. Returns its node ID.',
    {
      name: { type: 'string' },
      parent_id: {
        type: 'string',
        description: 'Folder node ID to create it in. Omit for the top level.',
      },
      icon: iconSchema,
      ...position,
    },
    ['name'],
    async args => {
      const name = str(args, 'name')!;
      const parentId = str(args, 'parent_id', false) ?? null;
      const icon = normalizeIcon(args.icon);
      const id = nanoid();
      await data.mutate(
        workspaceId,
        foldersDoc,
        userId,
        doc => {
          const rows = tableRows(doc) as FolderRow[];
          if (parentId) {
            const parent = rows.find(row => row.id === parentId);
            if (!parent || parent.type !== 'folder') {
              throw new Error('parent_id is not a folder');
            }
          }
          const siblings = rows.filter(
            row => (row.parentId ?? null) === parentId
          );
          tableUpsert(doc, id, {
            id,
            parentId: parentId ?? undefined,
            type: 'folder',
            data: name,
            index: placeIndex(siblings, positionOf(args)),
          });
        },
        { create: true }
      );
      if (icon) {
        await data.mutate(
          workspaceId,
          iconsDoc,
          userId,
          doc => tableUpsert(doc, `folder:${id}`, { id: `folder:${id}`, icon }),
          { create: true }
        );
      }
      return { success: true, node_id: id };
    },
    'write'
  );

  define(
    'rename_folder',
    'Rename Folder',
    'Renames a folder.',
    { folder_id: { type: 'string' }, name: { type: 'string' } },
    ['folder_id', 'name'],
    async args => {
      const id = str(args, 'folder_id')!;
      const name = str(args, 'name')!;
      await data.mutate(workspaceId, foldersDoc, userId, doc => {
        const row = tableRow(doc, id) as FolderRow | null;
        if (!row || row.type !== 'folder') throw new Error('Folder not found');
        tableUpsert(doc, id, { data: name });
      });
      return { success: true };
    },
    'write'
  );

  define(
    'delete_folder',
    'Delete Folder',
    'Deletes a folder with its sub-folders and links. The documents themselves are kept.',
    { folder_id: { type: 'string' } },
    ['folder_id'],
    async args => {
      const id = str(args, 'folder_id')!;
      const removed = await data.mutate(
        workspaceId,
        foldersDoc,
        userId,
        doc => {
          const rows = tableRows(doc) as FolderRow[];
          const root = rows.find(row => row.id === id);
          if (!root || root.type !== 'folder')
            throw new Error('Folder not found');
          const stack = [root];
          let count = 0;
          while (stack.length) {
            const current = stack.pop()!;
            stack.push(...rows.filter(row => row.parentId === current.id));
            tableDelete(doc, current.id, 'id');
            count++;
          }
          return count;
        }
      );
      return { success: true, removed_nodes: removed };
    },
    'write'
  );

  define(
    'move_node',
    'Move or Reorder Sidebar Node',
    'Moves a folder or a link to another folder (or to the top level) and/or changes its order among its siblings. To only reorder, keep the same parent and give before_id, after_id or first.',
    {
      node_id: { type: 'string' },
      parent_id: {
        type: ['string', 'null'],
        description:
          'Destination folder node ID, or null for the top level (folders only). Omit to keep the current parent.',
      },
      ...position,
    },
    ['node_id'],
    async args => {
      const id = str(args, 'node_id')!;
      await data.mutate(workspaceId, foldersDoc, userId, doc => {
        const rows = tableRows(doc) as FolderRow[];
        const node = rows.find(row => row.id === id);
        if (!node) throw new Error('Node not found');
        const parentId =
          args.parent_id === undefined
            ? (node.parentId ?? null)
            : ((args.parent_id as string | null) ?? null);
        if (parentId) {
          const parent = rows.find(row => row.id === parentId);
          if (!parent || parent.type !== 'folder') {
            throw new Error('parent_id is not a folder');
          }
          // a folder cannot be moved into itself or one of its descendants
          let cursor: string | null = parentId;
          const seen = new Set<string>();
          while (cursor && !seen.has(cursor)) {
            if (cursor === id) {
              throw new Error('Cannot move a folder into itself');
            }
            seen.add(cursor);
            cursor = rows.find(row => row.id === cursor)?.parentId ?? null;
          }
        } else if (node.type !== 'folder' && node.type !== 'divider') {
          throw new Error('Only folders can be at the top level');
        }
        // EclipSes: dividers only live at the top level
        if (parentId && node.type === 'divider') {
          throw new Error('A divider can only be at the top level');
        }
        const siblings = rows.filter(
          row => (row.parentId ?? null) === parentId && row.id !== id
        );
        tableUpsert(doc, id, {
          parentId,
          index: placeIndex(siblings, positionOf(args)),
        });
      });
      return { success: true };
    },
    'write'
  );

  define(
    'add_to_folder',
    'Add Document, Tag or Collection to Folder',
    'Links a document, a tag or a collection inside a folder, at a chosen position. Returns the link node ID.',
    {
      folder_id: { type: 'string' },
      type: { type: 'string', enum: ['doc', 'tag', 'collection'] },
      target_id: {
        type: 'string',
        description: 'The document, tag or collection ID.',
      },
      ...position,
    },
    ['folder_id', 'target_id'],
    async args => {
      const folderId = str(args, 'folder_id')!;
      const targetId = str(args, 'target_id')!;
      const type = (str(args, 'type', false) ?? 'doc') as FolderRow['type'];
      if (!['doc', 'tag', 'collection'].includes(type)) {
        throw new Error('type must be doc, tag or collection');
      }
      return await data.mutate(workspaceId, foldersDoc, userId, doc => {
        const rows = tableRows(doc) as FolderRow[];
        const folder = rows.find(row => row.id === folderId);
        if (!folder || folder.type !== 'folder') {
          throw new Error('Folder not found');
        }
        const siblings = rows.filter(row => row.parentId === folderId);
        const existing = siblings.find(
          row => row.type === type && row.data === targetId
        );
        if (existing) {
          return { success: true, node_id: existing.id, already_linked: true };
        }
        const id = nanoid();
        tableUpsert(doc, id, {
          id,
          parentId: folderId,
          type,
          data: targetId,
          index: placeIndex(siblings, positionOf(args)),
        });
        return { success: true, node_id: id };
      });
    },
    'write'
  );

  define(
    'remove_from_folder',
    'Remove Link from Folder',
    'Removes a link (document, tag or collection) from a folder. Give the link node ID, or the folder ID with the target ID. The target itself is kept.',
    {
      node_id: { type: 'string' },
      folder_id: { type: 'string' },
      target_id: { type: 'string' },
    },
    [],
    async args => {
      const nodeId = str(args, 'node_id', false);
      const folderId = str(args, 'folder_id', false);
      const targetId = str(args, 'target_id', false);
      const removed = await data.mutate(
        workspaceId,
        foldersDoc,
        userId,
        doc => {
          const rows = tableRows(doc) as FolderRow[];
          const links = rows.filter(
            row =>
              row.type !== 'folder' &&
              (nodeId
                ? row.id === nodeId
                : row.parentId === folderId && row.data === targetId)
          );
          links.forEach(link => tableDelete(doc, link.id, 'id'));
          return links.length;
        }
      );
      if (!removed) throw new Error('Link not found');
      return { success: true, removed };
    },
    'write'
  );

  // --------------------------------------------------------------- icons ---

  define(
    'set_icon',
    'Set or Remove Icon',
    'Sets or removes the icon of a document, a folder, a tag or a collection.',
    {
      target_type: { type: 'string', enum: ICON_TARGETS },
      target_id: {
        type: 'string',
        description: 'Document ID, folder node ID, tag ID or collection ID.',
      },
      icon: iconSchema,
    },
    ['target_type', 'target_id'],
    async args => {
      const type = str(args, 'target_type')!;
      if (!ICON_TARGETS.includes(type)) {
        throw new Error(
          `target_type must be one of: ${ICON_TARGETS.join(', ')}`
        );
      }
      const key = `${type}:${str(args, 'target_id')!}`;
      const icon = normalizeIcon(args.icon);
      await data.mutate(
        workspaceId,
        iconsDoc,
        userId,
        doc => {
          if (icon) tableUpsert(doc, key, { id: key, icon });
          else tableDelete(doc, key, 'id');
        },
        { create: true }
      );
      return { success: true, icon: describeIcon(icon) ?? null };
    },
    'write'
  );

  // EclipSes: default icon of the sub-pages of a page (the app sets it in the
  // sidebar configuration mode, "⋯" > "Ícone das subpáginas")
  const childIconOf = async (docId: string) =>
    parseChildIcon(
      tableRow(await data.loadOrEmpty(workspaceId, propertiesDoc), docId)
        ?.eclipsesChildIcon
    );

  define(
    'get_child_icon',
    'Get Default Sub-page Icon',
    'Returns the default icon of the sub-pages of a page: the icon every new sub-page created inside it gets (sidebar "+", "Add linked page", "/" New Doc, "@" create, a ticket of a pendências page). null when none is set. get_workspace_structure also shows it as "child_icon".',
    { doc_id: { type: 'string' } },
    ['doc_id'],
    async args => {
      const docId = String(str(args, 'doc_id'));
      const icon = await childIconOf(docId);
      return {
        doc_id: docId,
        child_icon: icon,
      };
    }
  );

  define(
    'set_child_icon',
    'Set or Remove Default Sub-page Icon',
    'Sets (or removes, with icon null) the default icon of the sub-pages of a page. From then on every sub-page created inside that page gets this icon (pages that already have an icon keep theirs; existing sub-pages are not changed). Same icon formats as set_icon. Owners and admins only.',
    {
      doc_id: { type: 'string', description: 'ID of the parent page.' },
      icon: iconSchema,
    },
    ['doc_id'],
    async args => {
      const docId = String(str(args, 'doc_id'));
      const root = await data.loadOrEmpty(workspaceId, workspaceId);
      pageOf(root, docId);
      const icon = normalizeIcon(args.icon);
      await data.mutate(
        workspaceId,
        propertiesDoc,
        userId,
        doc =>
          tableUpsert(doc, docId, {
            id: docId,
            eclipsesChildIcon: icon ? JSON.stringify(icon) : null,
          }),
        { create: true }
      );
      return { success: true, child_icon: describeIcon(icon) ?? null };
    },
    'admin'
  );

  // ---------------------------------------------------------------- tags ---

  define(
    'create_tag',
    'Create Tag',
    `Creates a tag. Colors: ${TAG_COLORS.join(', ')}.`,
    { name: { type: 'string' }, color: { type: 'string' } },
    ['name'],
    async args => {
      const name = str(args, 'name')!;
      const color = tagColor(str(args, 'color', false));
      const id = nanoid();
      await data.mutate(workspaceId, workspaceId, userId, doc => {
        const now = Date.now();
        writeTagOptions(doc, [
          ...tagOptionsOf(doc),
          { id, value: name, color, createDate: now, updateDate: now },
        ]);
      });
      return { success: true, tag_id: id };
    },
    'write'
  );

  define(
    'update_tag',
    'Update Tag',
    'Renames a tag and/or changes its color.',
    {
      tag_id: { type: 'string' },
      name: { type: 'string' },
      color: { type: 'string' },
    },
    ['tag_id'],
    async args => {
      const id = str(args, 'tag_id')!;
      const name = str(args, 'name', false);
      const color = str(args, 'color', false);
      await data.mutate(workspaceId, workspaceId, userId, doc => {
        const options = tagOptionsOf(doc);
        if (!options.some(option => option.id === id)) {
          throw new Error('Tag not found');
        }
        writeTagOptions(
          doc,
          options.map(option =>
            option.id === id
              ? {
                  ...option,
                  value: name ?? option.value,
                  color: color ? tagColor(color) : option.color,
                  updateDate: Date.now(),
                }
              : option
          )
        );
      });
      return { success: true };
    },
    'write'
  );

  define(
    'delete_tag',
    'Delete Tag',
    'Deletes a tag and removes it from every document.',
    { tag_id: { type: 'string' } },
    ['tag_id'],
    async args => {
      const id = str(args, 'tag_id')!;
      await data.mutate(workspaceId, workspaceId, userId, doc => {
        const options = tagOptionsOf(doc);
        if (!options.some(option => option.id === id)) {
          throw new Error('Tag not found');
        }
        writeTagOptions(
          doc,
          options.filter(option => option.id !== id)
        );
        for (const page of pagesOf(doc)) {
          const tags = page.get('tags');
          const current = (
            tags instanceof Y.Array ? tags.toArray() : []
          ) as string[];
          if (current.includes(id)) {
            page.set('tags', toShared(current.filter(tag => tag !== id)));
          }
        }
      });
      return { success: true };
    },
    'write'
  );

  define(
    'set_document_tags',
    'Set Document Tags',
    'Replaces the tags of a document with the given tag IDs (an empty list removes all).',
    {
      doc_id: { type: 'string' },
      tag_ids: { type: 'array', items: { type: 'string' } },
    },
    ['doc_id', 'tag_ids'],
    async args => {
      const docId = str(args, 'doc_id')!;
      const tagIds = Array.isArray(args.tag_ids)
        ? (args.tag_ids as unknown[]).map(String)
        : [];
      await data.mutate(workspaceId, workspaceId, userId, doc => {
        const known = new Set(tagOptionsOf(doc).map(option => option.id));
        const unknown = tagIds.filter(id => !known.has(id));
        if (unknown.length) {
          throw new Error(`Unknown tag IDs: ${unknown.join(', ')}`);
        }
        pageOf(doc, docId).set('tags', toShared([...new Set(tagIds)]));
      });
      return { success: true };
    },
    'write'
  );

  // ----------------------------------------------------------- documents ---

  define(
    'trash_document',
    'Move Document to Trash',
    'Moves a document to the trash. It can be restored with restore_document.',
    { doc_id: { type: 'string' } },
    ['doc_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      await data.mutate(workspaceId, workspaceId, userId, doc => {
        const page = pageOf(doc, docId);
        page.set('trash', true);
        page.set('trashDate', Date.now());
      });
      return { success: true };
    },
    'write'
  );

  define(
    'restore_document',
    'Restore Document from Trash',
    'Restores a document that is in the trash.',
    { doc_id: { type: 'string' } },
    ['doc_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      await data.mutate(workspaceId, workspaceId, userId, doc => {
        const page = pageOf(doc, docId);
        page.set('trash', false);
        page.delete('trashDate');
      });
      return { success: true };
    },
    'write'
  );

  define(
    'set_document_properties',
    'Set Document Properties',
    'Sets properties of a document. Known ones: primaryMode ("page" or "edgeless"), pageWidth ("standard" or "fullWidth"), isTemplate (boolean), journal ("YYYY-MM-DD"), edgelessColorTheme, and custom properties as "custom:<propertyId>". A null value removes the property.',
    {
      doc_id: { type: 'string' },
      properties: { type: 'object' },
    },
    ['doc_id', 'properties'],
    async args => {
      const docId = str(args, 'doc_id')!;
      const properties = args.properties;
      if (!properties || typeof properties !== 'object') {
        throw new Error('"properties" must be an object');
      }
      const { id: _ignored, ...rest } = properties as Record<string, unknown>;
      await data.mutate(
        workspaceId,
        propertiesDoc,
        userId,
        doc => tableUpsert(doc, docId, { id: docId, ...rest }),
        { create: true }
      );
      return { success: true };
    },
    'write'
  );

  // ----------------------------------------------------------- workspace ---

  define(
    'update_workspace',
    'Rename Workspace',
    'Changes the workspace name.',
    { name: { type: 'string' } },
    ['name'],
    async args => {
      const name = str(args, 'name')!;
      await data.mutate(workspaceId, workspaceId, userId, doc => {
        metaOf(doc).set('name', name);
      });
      await db.workspace.update({ where: { id: workspaceId }, data: { name } });
      return { success: true };
    },
    'admin'
  );

  // ------------------------------------------------------- generic access ---

  define(
    'table_upsert_row',
    'Create or Update Workspace Table Row',
    'Creates or updates one row of a workspace data table (see table_rows). Fields set to null are removed. Use it for anything without a dedicated tool, such as custom property definitions (docCustomPropertyInfo) or pinned collections.',
    {
      table: { type: 'string' },
      key: { type: 'string', description: 'Primary key of the row.' },
      data: { type: 'object' },
    },
    ['table', 'key', 'data'],
    async args => {
      const table = str(args, 'table')!;
      if (!/^[A-Za-z][A-Za-z0-9]*$/.test(table)) {
        throw new Error('invalid table name');
      }
      const key = str(args, 'key')!;
      const keyField = WORKSPACE_TABLE_KEYS[table] ?? 'id';
      if (!args.data || typeof args.data !== 'object') {
        throw new Error('"data" must be an object');
      }
      await data.mutate(
        workspaceId,
        data.tableDocId(workspaceId, table),
        userId,
        doc =>
          tableUpsert(doc, key, {
            ...(args.data as Record<string, unknown>),
            [keyField]: key,
          }),
        { create: true }
      );
      return { success: true };
    },
    'admin'
  );

  define(
    'table_delete_row',
    'Delete Workspace Table Row',
    'Deletes one row of a workspace data table (see table_rows).',
    { table: { type: 'string' }, key: { type: 'string' } },
    ['table', 'key'],
    async args => {
      const table = str(args, 'table')!;
      const key = str(args, 'key')!;
      const deleted = await data.mutate(
        workspaceId,
        data.tableDocId(workspaceId, table),
        userId,
        doc => tableDelete(doc, key, WORKSPACE_TABLE_KEYS[table] ?? 'id')
      );
      if (!deleted) throw new Error('Row not found');
      return { success: true };
    },
    'admin'
  );

  define(
    'raw_patch_doc',
    'Patch Raw Document',
    'Low-level edit of any stored Yjs document, for anything without a dedicated tool. Read the document with raw_get_doc first. Each operation has "op" and "path" (top-level type name, then keys and array indexes): "set" (key in a map, or index in an array) with "value"; "delete" (a key or an index); "insert" into an array ("values", optional "index") or into a text ("value", optional "index", optional "attributes" for formatting, e.g. {"reference":{"type":"LinkedPage","pageId":"<doc id>"}} with value " " for a link to a page); "remove" from an array or a text ("index", "length"); "text" replaces a whole text with "value". With "as":"y", objects and arrays in the value become shared maps and arrays, and {"$text":"..."} becomes a shared text; this is what page blocks and the workspace meta use. A wrong edit can break a page, so change only what you have read.',
    {
      doc_id: { type: 'string' },
      operations: { type: 'array', items: { type: 'object' }, minItems: 1 },
      create: {
        type: 'boolean',
        description: 'Create the document when it does not exist.',
      },
    },
    ['doc_id', 'operations'],
    async args => {
      const docId = str(args, 'doc_id')!;
      const operations = args.operations;
      if (!Array.isArray(operations) || !operations.length) {
        throw new Error('"operations" must be a non-empty array');
      }
      await data.mutate(
        workspaceId,
        docId,
        userId,
        doc => {
          operations.forEach((operation, i) => {
            try {
              applyRawOperation(doc, operation as RawPatchOperation);
            } catch (error) {
              throw new Error(
                `operation ${i}: ${error instanceof Error ? error.message : 'invalid'}`
              );
            }
          });
        },
        { create: args.create === true }
      );
      return { success: true, applied: operations.length };
    },
    'admin'
  );

  return tools;
}
