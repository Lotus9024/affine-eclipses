// EclipSes: MCP tools for what lives inside and around pages: database blocks
// (tables/kanban inside a page), images and blobs, collections, favorites,
// members, comments, the workspace avatar and permanent deletion.
import { createHash, randomBytes } from 'node:crypto';

import * as Y from 'yjs';

import type { WorkspaceBlobStorage } from '../../../core/storage';
import type { Models } from '../../../models';
import { WorkspaceMemberStatus, WorkspaceRole } from '../../../models';
import type { EclipsesToolContext } from './eclipses-tools';
import {
  employeeReport,
  type EmployeeRow,
  type TimeEntryRow,
} from './employees';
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
import {
  type JsonValue,
  tableDelete,
  tableRow,
  tableRows,
  tableUpsert,
  toShared,
} from './workspace-data';

export type EclipsesContentContext = EclipsesToolContext & {
  models: Models;
  blobs: WorkspaceBlobStorage;
  /** Absolute URL of a server path, for public links. */
  link: (path: string) => string;
};

type Args = Record<string, unknown>;
type Block = Y.Map<unknown>;
type Column = {
  id: string;
  name: string;
  type: string;
  data?: { options?: { id: string; value: string; color: string }[] };
};

const OPTION_COLORS = [
  'blue',
  'green',
  'orange',
  'purple',
  'red',
  'teal',
  'yellow',
  'magenta',
  'grey',
  'white',
].map(name => `var(--affine-v2-chip-label-${name})`);
const COLUMN_TYPES = [
  'rich-text',
  'select',
  'multi-select',
  'number',
  'checkbox',
  'progress',
  'link',
  'date',
];
const MAX_BLOB_BYTES = 10 * 1024 * 1024;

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

function nanoid(size = 10) {
  const alphabet =
    'useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict';
  const bytes = randomBytes(size);
  let id = '';
  for (let i = 0; i < size; i++) id += alphabet[bytes[i] & 63];
  return id;
}

function decodeDataUrl(value: string) {
  const match = /^data:([a-z0-9.+/-]+);base64,(.+)$/is.exec(value);
  if (!match) {
    throw new Error('expected a data URL (data:<mime>;base64,<data>)');
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length) throw new Error('the data URL is empty');
  if (buffer.length > MAX_BLOB_BYTES) {
    throw new Error(`file is too large (limit ${MAX_BLOB_BYTES} bytes)`);
  }
  return { mime: match[1].toLowerCase(), buffer };
}

/** Same key the client derives for a blob: URL-safe base64 of its SHA-256. */
function blobKey(buffer: Buffer) {
  return createHash('sha256')
    .update(buffer)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

// ------------------------------------------------------------ page blocks ---

function blocksOf(doc: Y.Doc) {
  return doc.getMap<Block>('blocks');
}

function childrenOf(block: Block): Y.Array<string> {
  let children = block.get('sys:children');
  if (!(children instanceof Y.Array)) {
    children = new Y.Array<string>();
    block.set('sys:children', children);
  }
  return children as Y.Array<string>;
}

function flavourOf(block: Block) {
  return String(block.get('sys:flavour') ?? '');
}

function textOf(value: unknown) {
  if (value instanceof Y.Text) return value.toString();
  return value === undefined || value === null ? '' : String(value);
}

function newBlock(
  doc: Y.Doc,
  flavour: string,
  version: number,
  props: Record<string, unknown>,
  userId: string
) {
  const id = nanoid();
  const block = new Y.Map<unknown>();
  block.set('sys:id', id);
  block.set('sys:flavour', flavour);
  block.set('sys:version', version);
  block.set('sys:children', new Y.Array<string>());
  for (const [key, value] of Object.entries(props)) {
    block.set(`prop:${key}`, value);
  }
  const now = Date.now();
  block.set('prop:meta:createdAt', now);
  block.set('prop:meta:createdBy', userId);
  block.set('prop:meta:updatedAt', now);
  block.set('prop:meta:updatedBy', userId);
  blocksOf(doc).set(id, block);
  return { id, block };
}

/** The note that holds the page content (not an edgeless-only note). */
function mainNote(doc: Y.Doc): Block {
  const blocks = blocksOf(doc);
  const all = [...blocks.values()].filter(
    (b): b is Block => b instanceof Y.Map
  );
  const page = all.find(b => flavourOf(b) === 'affine:page');
  if (!page) throw new Error('This document has no page block');
  const noteIds = childrenOf(page).toArray();
  const notes = noteIds
    .map(id => blocks.get(id))
    .filter((b): b is Block => !!b && flavourOf(b) === 'affine:note');
  const note =
    notes.find(n => n.get('prop:displayMode') !== 'edgeless') ?? notes[0];
  if (!note) throw new Error('This document has no note to add content to');
  return note;
}

function databaseBlock(doc: Y.Doc, id: string): Block {
  const block = blocksOf(doc).get(id);
  if (!(block instanceof Y.Map) || flavourOf(block) !== 'affine:database') {
    throw new Error('database_id is not a database block of this document');
  }
  return block;
}

function columnsArray(block: Block): Y.Array<unknown> {
  let columns = block.get('prop:columns');
  if (!(columns instanceof Y.Array)) {
    columns = new Y.Array<unknown>();
    block.set('prop:columns', columns);
  }
  return columns as Y.Array<unknown>;
}

function readColumns(block: Block): Column[] {
  return columnsArray(block).toJSON() as Column[];
}

function cellsMap(block: Block): Y.Map<unknown> {
  let cells = block.get('prop:cells');
  if (!(cells instanceof Y.Map)) {
    cells = new Y.Map<unknown>();
    block.set('prop:cells', cells);
  }
  return cells as Y.Map<unknown>;
}

function findColumn(columns: Column[], key: string) {
  const column =
    columns.find(c => c.id === key) ??
    columns.find(c => c.name.toLowerCase() === key.toLowerCase());
  if (!column) throw new Error(`Column "${key}" not found`);
  return column;
}

/** Makes sure a select option exists and returns its ID. */
function ensureOption(block: Block, column: Column, name: string) {
  const options = column.data?.options ?? [];
  const existing =
    options.find(o => o.id === name) ??
    options.find(o => o.value.toLowerCase() === name.toLowerCase());
  if (existing) return existing.id;

  const option = {
    id: nanoid(),
    value: name,
    color: OPTION_COLORS[options.length % OPTION_COLORS.length],
  };
  const columns = columnsArray(block);
  const index = readColumns(block).findIndex(c => c.id === column.id);
  const updated = {
    ...column,
    data: { ...(column.data ?? {}), options: [...options, option] },
  };
  columns.delete(index, 1);
  columns.insert(index, [toShared(updated as unknown as JsonValue)]);
  column.data = updated.data;
  return option.id;
}

function encodeCell(block: Block, column: Column, value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  switch (column.type) {
    case 'select':
      return ensureOption(block, column, String(value));
    case 'multi-select': {
      const names = Array.isArray(value) ? value : [value];
      return toShared(
        names.map(name => ensureOption(block, column, String(name)))
      );
    }
    case 'number':
    case 'progress': {
      const number = Number(value);
      if (Number.isNaN(number)) {
        throw new Error(`Column "${column.name}" needs a number`);
      }
      return number;
    }
    case 'checkbox':
      return value === true || value === 'true';
    case 'date': {
      // a date without time is stored at noon UTC, so it shows as the same
      // day in the viewer's timezone
      const raw = String(value);
      const time =
        typeof value === 'number'
          ? value
          : new Date(
              /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00Z` : raw
            ).getTime();
      if (Number.isNaN(time)) {
        throw new Error(`Column "${column.name}" needs a date (ISO 8601)`);
      }
      return time;
    }
    case 'rich-text':
      return new Y.Text(String(value));
    default:
      return typeof value === 'object' ? toShared(value as JsonValue) : value;
  }
}

function decodeCell(column: Column, value: unknown): unknown {
  const options = column.data?.options ?? [];
  const optionName = (id: unknown) =>
    options.find(o => o.id === id)?.value ?? id;
  switch (column.type) {
    case 'select':
      return value === undefined || value === null ? null : optionName(value);
    case 'multi-select':
      return Array.isArray(value) ? value.map(optionName) : [];
    case 'date':
      return typeof value === 'number' ? new Date(value).toISOString() : null;
    default:
      return value ?? null;
  }
}

function setCells(
  block: Block,
  rowId: string,
  values: Record<string, unknown>
) {
  const columns = readColumns(block);
  const cells = cellsMap(block);
  let row = cells.get(rowId);
  if (!(row instanceof Y.Map)) {
    row = new Y.Map<unknown>();
    cells.set(rowId, row);
  }
  for (const [key, raw] of Object.entries(values)) {
    const column = findColumn(columns, key);
    const encoded = encodeCell(block, column, raw);
    if (encoded === undefined) {
      (row as Y.Map<unknown>).delete(column.id);
      continue;
    }
    const cell = new Y.Map<unknown>();
    cell.set('columnId', column.id);
    cell.set('value', encoded);
    (row as Y.Map<unknown>).set(column.id, cell);
  }
}

function addRow(
  doc: Y.Doc,
  block: Block,
  userId: string,
  title: string,
  cells?: Record<string, unknown>
) {
  const { id } = newBlock(
    doc,
    'affine:paragraph',
    1,
    { type: 'text', text: new Y.Text(title), collapsed: false },
    userId
  );
  childrenOf(block).push([id]);
  if (cells && Object.keys(cells).length) setCells(block, id, cells);
  return id;
}

function viewsArray(block: Block): Y.Array<unknown> {
  let views = block.get('prop:views');
  if (!(views instanceof Y.Array)) {
    views = new Y.Array<unknown>();
    block.set('prop:views', views);
  }
  return views as Y.Array<unknown>;
}

/** Rewrites every view with `change` applied to its plain JSON form. */
function updateViews(
  block: Block,
  change: (view: Record<string, unknown>) => Record<string, unknown>
) {
  const views = viewsArray(block);
  const next = (views.toJSON() as Record<string, unknown>[]).map(change);
  views.delete(0, views.length);
  views.insert(
    0,
    next.map(view => toShared(view as JsonValue))
  );
}

function describeDatabase(doc: Y.Doc, block: Block) {
  const blocks = blocksOf(doc);
  const columns = readColumns(block);
  const cells = cellsMap(block).toJSON() as Record<
    string,
    Record<string, { value?: unknown }>
  >;
  return {
    database_id: String(block.get('sys:id')),
    title: textOf(block.get('prop:title')),
    views: (viewsArray(block).toJSON() as Record<string, unknown>[]).map(
      view => ({ view_id: view.id, name: view.name, mode: view.mode })
    ),
    columns: columns.map(column => ({
      column_id: column.id,
      name: column.name,
      type: column.type,
      options: column.data?.options?.map(o => o.value),
    })),
    rows: childrenOf(block)
      .toArray()
      .map(rowId => {
        const row = blocks.get(rowId);
        const values: Record<string, unknown> = {};
        for (const column of columns) {
          if (column.type === 'title') continue;
          values[column.name] = decodeCell(
            column,
            cells[rowId]?.[column.id]?.value
          );
        }
        return {
          row_id: rowId,
          title: row instanceof Y.Map ? textOf(row.get('prop:text')) : '',
          cells: values,
        };
      }),
  };
}

export function buildEclipsesContentTools(
  ctx: EclipsesContentContext
): WorkspaceMcpToolDefinition[] {
  const { userId, workspaceId, data, ac, db, models, blobs } = ctx;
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

  const canRead = async (docId: string) => {
    const ok = await ac
      .user(userId)
      .workspace(workspaceId)
      .doc(docId)
      .can('Doc.Read');
    if (!ok) throw new Error(`Document ${docId} not found`);
  };
  const canUpdate = async (docId: string) => {
    const ok = await ac
      .user(userId)
      .workspace(workspaceId)
      .doc(docId)
      .can('Doc.Update');
    if (!ok) throw new Error(`Document ${docId} not found`);
  };
  const loadPage = async (docId: string) => {
    await canRead(docId);
    const doc = await data.load(workspaceId, docId);
    if (!doc) throw new Error(`Document ${docId} not found`);
    return doc;
  };

  const cellsSchema = {
    type: 'object',
    description:
      'Values by column name or column ID. select: option name (created when missing); multi-select: list of option names; number/progress: number; checkbox: boolean; date: ISO 8601 string; rich-text and link: string. null clears the cell.',
  };

  // ------------------------------------------------------------ databases ---

  define(
    'list_databases',
    'List Databases in Document',
    'Lists the database blocks (tables and kanban boards inside a page) of a document, with their columns and row count.',
    { doc_id: { type: 'string' } },
    ['doc_id'],
    async args => {
      const doc = await loadPage(str(args, 'doc_id')!);
      return {
        databases: [...blocksOf(doc).values()]
          .filter(
            (b): b is Block =>
              b instanceof Y.Map && flavourOf(b) === 'affine:database'
          )
          .map(block => {
            const info = describeDatabase(doc, block);
            return {
              database_id: info.database_id,
              title: info.title,
              views: info.views,
              columns: info.columns,
              row_count: info.rows.length,
            };
          }),
      };
    }
  );

  define(
    'get_database',
    'Read Database',
    'Returns a database block: its views, its columns (with select options) and every row with its title and cell values by column name.',
    { doc_id: { type: 'string' }, database_id: { type: 'string' } },
    ['doc_id', 'database_id'],
    async args => {
      const doc = await loadPage(str(args, 'doc_id')!);
      return describeDatabase(
        doc,
        databaseBlock(doc, str(args, 'database_id')!)
      );
    }
  );

  define(
    'create_database',
    'Create Database in Document',
    `Adds a database block (a table, or a kanban board) at the end of a document. Column types: ${COLUMN_TYPES.join(', ')}. Every row also has a title. Optionally creates rows. Returns the database ID.`,
    {
      doc_id: { type: 'string' },
      title: { type: 'string' },
      columns: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            type: { type: 'string', enum: COLUMN_TYPES },
            options: { type: 'array', items: { type: 'string' } },
          },
          required: ['name'],
        },
      },
      rows: {
        type: 'array',
        items: {
          type: 'object',
          properties: { title: { type: 'string' }, cells: cellsSchema },
        },
      },
      view: { type: 'string', enum: ['table', 'kanban'] },
    },
    ['doc_id', 'title'],
    async args => {
      const docId = str(args, 'doc_id')!;
      const title = str(args, 'title')!;
      await canUpdate(docId);
      const specs = (Array.isArray(args.columns) ? args.columns : []) as {
        name?: string;
        type?: string;
        options?: string[];
      }[];
      const columns: Column[] = specs.map(spec => {
        const type = spec.type ?? 'rich-text';
        if (!spec.name) throw new Error('every column needs a name');
        if (!COLUMN_TYPES.includes(type)) {
          throw new Error(`unknown column type "${type}"`);
        }
        return {
          id: nanoid(),
          name: spec.name,
          type,
          data:
            type === 'select' || type === 'multi-select'
              ? {
                  options: (spec.options ?? []).map((value, i) => ({
                    id: nanoid(),
                    value: String(value),
                    color: OPTION_COLORS[i % OPTION_COLORS.length],
                  })),
                }
              : {},
        };
      });
      const kanban = args.view === 'kanban';
      const groupColumn = columns.find(c => c.type === 'select');
      if (kanban && !groupColumn) {
        throw new Error('a kanban view needs a select column to group by');
      }
      const viewColumns = [
        { id: 'title', hide: false, width: 260 },
        ...columns.map(c => ({ id: c.id, hide: false, width: 180 })),
      ];
      const header = { titleColumn: 'title', iconColumn: 'type' };
      const filter = { type: 'group', op: 'and', conditions: [] };
      const view = kanban
        ? {
            id: nanoid(),
            name: 'Kanban View',
            mode: 'kanban',
            columns: viewColumns.map(({ id, hide }) => ({ id, hide })),
            filter,
            groupBy: {
              type: 'groupBy',
              columnId: groupColumn!.id,
              name: 'select',
            },
            header,
            groupProperties: [],
          }
        : {
            id: nanoid(),
            name: 'Table View',
            mode: 'table',
            columns: viewColumns,
            filter,
            header,
          };

      const result = await data.mutate(workspaceId, docId, userId, doc => {
        const note = mainNote(doc);
        const { id, block } = newBlock(
          doc,
          'affine:database',
          3,
          {
            title: new Y.Text(title),
            cells: new Y.Map<unknown>(),
            columns: toShared(columns as unknown as JsonValue),
            views: toShared([view] as unknown as JsonValue),
          },
          userId
        );
        childrenOf(note).push([id]);
        const rowIds = (
          (Array.isArray(args.rows) ? args.rows : []) as {
            title?: string;
            cells?: Record<string, unknown>;
          }[]
        ).map(row => addRow(doc, block, userId, row.title ?? '', row.cells));
        return { database_id: id, row_ids: rowIds };
      });
      return { success: true, ...result };
    },
    'write'
  );

  define(
    'database_add_row',
    'Add Database Row',
    'Adds a row to a database block. Returns the row ID.',
    {
      doc_id: { type: 'string' },
      database_id: { type: 'string' },
      title: { type: 'string' },
      cells: cellsSchema,
    },
    ['doc_id', 'database_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      await canUpdate(docId);
      const rowId = await data.mutate(workspaceId, docId, userId, doc =>
        addRow(
          doc,
          databaseBlock(doc, str(args, 'database_id')!),
          userId,
          str(args, 'title', false) ?? '',
          args.cells as Record<string, unknown> | undefined
        )
      );
      return { success: true, row_id: rowId };
    },
    'write'
  );

  define(
    'database_update_row',
    'Update Database Row',
    'Changes the title and/or cell values of a database row.',
    {
      doc_id: { type: 'string' },
      database_id: { type: 'string' },
      row_id: { type: 'string' },
      title: { type: 'string' },
      cells: cellsSchema,
    },
    ['doc_id', 'database_id', 'row_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      const rowId = str(args, 'row_id')!;
      await canUpdate(docId);
      await data.mutate(workspaceId, docId, userId, doc => {
        const block = databaseBlock(doc, str(args, 'database_id')!);
        if (!childrenOf(block).toArray().includes(rowId)) {
          throw new Error('row_id is not a row of this database');
        }
        if (typeof args.title === 'string') {
          const row = blocksOf(doc).get(rowId);
          const current = row?.get('prop:text');
          if (current instanceof Y.Text) {
            current.delete(0, current.length);
            current.insert(0, args.title);
          } else {
            row?.set('prop:text', new Y.Text(args.title));
          }
        }
        if (args.cells && typeof args.cells === 'object') {
          setCells(block, rowId, args.cells as Record<string, unknown>);
        }
      });
      return { success: true };
    },
    'write'
  );

  define(
    'database_delete_row',
    'Delete Database Row',
    'Deletes a row of a database block.',
    {
      doc_id: { type: 'string' },
      database_id: { type: 'string' },
      row_id: { type: 'string' },
    },
    ['doc_id', 'database_id', 'row_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      const rowId = str(args, 'row_id')!;
      await canUpdate(docId);
      await data.mutate(workspaceId, docId, userId, doc => {
        const block = databaseBlock(doc, str(args, 'database_id')!);
        const children = childrenOf(block);
        const index = children.toArray().indexOf(rowId);
        if (index === -1)
          throw new Error('row_id is not a row of this database');
        children.delete(index, 1);
        cellsMap(block).delete(rowId);
        blocksOf(doc).delete(rowId);
      });
      return { success: true };
    },
    'write'
  );

  define(
    'database_add_column',
    'Add Database Column',
    `Adds a column to a database block and shows it in every view. Types: ${COLUMN_TYPES.join(', ')}.`,
    {
      doc_id: { type: 'string' },
      database_id: { type: 'string' },
      name: { type: 'string' },
      type: { type: 'string', enum: COLUMN_TYPES },
      options: { type: 'array', items: { type: 'string' } },
    },
    ['doc_id', 'database_id', 'name'],
    async args => {
      const docId = str(args, 'doc_id')!;
      const type = str(args, 'type', false) ?? 'rich-text';
      if (!COLUMN_TYPES.includes(type)) {
        throw new Error(`unknown column type "${type}"`);
      }
      await canUpdate(docId);
      const id = nanoid();
      await data.mutate(workspaceId, docId, userId, doc => {
        const block = databaseBlock(doc, str(args, 'database_id')!);
        const options = Array.isArray(args.options) ? args.options : [];
        columnsArray(block).push([
          toShared({
            id,
            name: str(args, 'name')!,
            type,
            data:
              type === 'select' || type === 'multi-select'
                ? {
                    options: options.map((value, i) => ({
                      id: nanoid(),
                      value: String(value),
                      color: OPTION_COLORS[i % OPTION_COLORS.length],
                    })),
                  }
                : {},
          }),
        ]);
        updateViews(block, view => ({
          ...view,
          columns: [
            ...((view.columns as unknown[]) ?? []),
            view.mode === 'table' ? { id, hide: false, width: 180 } : { id },
          ],
        }));
      });
      return { success: true, column_id: id };
    },
    'write'
  );

  define(
    'database_update_column',
    'Rename Database Column',
    'Renames a column of a database block and/or replaces its select options (existing options keep their ID when the name matches).',
    {
      doc_id: { type: 'string' },
      database_id: { type: 'string' },
      column: { type: 'string', description: 'Column name or column ID.' },
      name: { type: 'string' },
      options: { type: 'array', items: { type: 'string' } },
    },
    ['doc_id', 'database_id', 'column'],
    async args => {
      const docId = str(args, 'doc_id')!;
      await canUpdate(docId);
      await data.mutate(workspaceId, docId, userId, doc => {
        const block = databaseBlock(doc, str(args, 'database_id')!);
        const all = readColumns(block);
        const column = findColumn(all, str(args, 'column')!);
        const index = all.findIndex(c => c.id === column.id);
        const previous = column.data?.options ?? [];
        const options = Array.isArray(args.options)
          ? args.options.map((value, i) => {
              const kept = previous.find(
                o => o.value.toLowerCase() === String(value).toLowerCase()
              );
              return (
                kept ?? {
                  id: nanoid(),
                  value: String(value),
                  color: OPTION_COLORS[i % OPTION_COLORS.length],
                }
              );
            })
          : previous;
        const columns = columnsArray(block);
        columns.delete(index, 1);
        columns.insert(index, [
          toShared({
            ...column,
            name: str(args, 'name', false) ?? column.name,
            data: Array.isArray(args.options)
              ? { ...(column.data ?? {}), options }
              : (column.data ?? {}),
          } as unknown as JsonValue),
        ]);
      });
      return { success: true };
    },
    'write'
  );

  define(
    'database_delete_column',
    'Delete Database Column',
    'Deletes a column of a database block with the values of its cells.',
    {
      doc_id: { type: 'string' },
      database_id: { type: 'string' },
      column: { type: 'string', description: 'Column name or column ID.' },
    },
    ['doc_id', 'database_id', 'column'],
    async args => {
      const docId = str(args, 'doc_id')!;
      await canUpdate(docId);
      await data.mutate(workspaceId, docId, userId, doc => {
        const block = databaseBlock(doc, str(args, 'database_id')!);
        const all = readColumns(block);
        const column = findColumn(all, str(args, 'column')!);
        columnsArray(block).delete(
          all.findIndex(c => c.id === column.id),
          1
        );
        for (const row of cellsMap(block).values()) {
          if (row instanceof Y.Map) row.delete(column.id);
        }
        updateViews(block, view => ({
          ...view,
          columns: ((view.columns as { id?: string }[]) ?? []).filter(
            c => c.id !== column.id
          ),
        }));
      });
      return { success: true };
    },
    'write'
  );

  // ------------------------------------------------------ blobs and images ---

  const putBlob = async (dataUrl: string) => {
    const { mime, buffer } = decodeDataUrl(dataUrl);
    const key = blobKey(buffer);
    await blobs.put(workspaceId, key, buffer);
    return { key, mime, size: buffer.length };
  };

  define(
    'upload_blob',
    'Upload File',
    'Stores a file (image or attachment) in the workspace from a data URL and returns its blob ID, which image and attachment blocks reference as sourceId.',
    { data_url: { type: 'string', description: 'data:<mime>;base64,<data>' } },
    ['data_url'],
    async args => {
      const blob = await putBlob(str(args, 'data_url')!);
      return {
        success: true,
        blob_id: blob.key,
        mime: blob.mime,
        bytes: blob.size,
        path: `/api/workspaces/${workspaceId}/blobs/${blob.key}`,
      };
    },
    'write'
  );

  define(
    'add_image_to_document',
    'Add Image to Document',
    'Adds an image at the end of a document, from a data URL or from a blob ID already uploaded.',
    {
      doc_id: { type: 'string' },
      data_url: { type: 'string', description: 'data:image/...;base64,...' },
      blob_id: { type: 'string' },
      caption: { type: 'string' },
    },
    ['doc_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      await canUpdate(docId);
      const dataUrl = str(args, 'data_url', false);
      let sourceId = str(args, 'blob_id', false);
      let size = -1;
      if (dataUrl) {
        const blob = await putBlob(dataUrl);
        sourceId = blob.key;
        size = blob.size;
      }
      if (!sourceId) throw new Error('give "data_url" or "blob_id"');
      const blockId = await data.mutate(workspaceId, docId, userId, doc => {
        const note = mainNote(doc);
        const { id } = newBlock(
          doc,
          'affine:image',
          1,
          {
            caption: str(args, 'caption', false) ?? '',
            sourceId,
            width: 0,
            height: 0,
            index: 'a0',
            xywh: '[0,0,0,0]',
            lockedBySelf: false,
            rotate: 0,
            size,
          },
          userId
        );
        childrenOf(note).push([id]);
        return id;
      });
      return { success: true, block_id: blockId, blob_id: sourceId };
    },
    'write'
  );

  define(
    'set_workspace_avatar',
    'Set Workspace Avatar',
    'Sets the workspace picture (the logo shown in the workspace list) from an image data URL.',
    { data_url: { type: 'string', description: 'data:image/...;base64,...' } },
    ['data_url'],
    async args => {
      const blob = await putBlob(str(args, 'data_url')!);
      await data.mutate(workspaceId, workspaceId, userId, doc => {
        doc.getMap<unknown>('meta').set('avatar', blob.key);
      });
      await db.workspace.update({
        where: { id: workspaceId },
        data: { avatarKey: blob.key },
      });
      return { success: true, blob_id: blob.key };
    },
    'admin'
  );

  define(
    'set_document_cover',
    'Set or Remove Page Cover',
    'Sets the cover (banner across the top of a page, like in Notion) from an image data URL, a blob ID already uploaded or a media library file_id, or removes it with remove=true.',
    {
      doc_id: { type: 'string' },
      data_url: { type: 'string', description: 'data:image/...;base64,...' },
      blob_id: { type: 'string' },
      file_id: {
        type: 'string',
        description: 'ID of a file of the media library (list_files).',
      },
      remove: { type: 'boolean' },
    },
    ['doc_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      await canUpdate(docId);
      const propertiesDoc = data.tableDocId(workspaceId, 'docProperties');
      if (args.remove === true) {
        await data.mutate(
          workspaceId,
          propertiesDoc,
          userId,
          doc => tableUpsert(doc, docId, { id: docId, cover: null }),
          { create: true }
        );
        return { success: true, cover: null };
      }
      const dataUrl = str(args, 'data_url', false);
      let key = str(args, 'blob_id', false);
      const fileId = str(args, 'file_id', false);
      if (fileId) key = (await libraryFile(fileId)).key;
      if (dataUrl) key = (await putBlob(dataUrl)).key;
      if (!key) {
        throw new Error('give "data_url", "blob_id", "file_id" or remove=true');
      }
      await data.mutate(
        workspaceId,
        propertiesDoc,
        userId,
        doc => tableUpsert(doc, docId, { id: docId, cover: key }),
        { create: true }
      );
      return { success: true, blob_id: key };
    },
    'write'
  );

  define(
    'employees_report',
    'Employees Time Report',
    'Report of the employees ("Funcionários"): hours worked in the work cycle (e.g. from the 6th to the 5th), monthly target, hours expected until today counting only work days, goal percent (worked / expected; over 100% means ahead), open shift and the clock-in/out records. Data lives in the tables employees and employeeTimeEntries (edit them with table_upsert_row / table_delete_row; times in ms).',
    {
      brand: {
        type: 'string',
        description: 'Brand folder, e.g. "EclipSe MM".',
      },
      employee_id: { type: 'string' },
      cycles_back: {
        type: 'number',
        description: '0 = current cycle (default), 1 = previous, ...',
      },
    },
    [],
    async args => {
      const people = (
        tableRows(
          await data.loadOrEmpty(
            workspaceId,
            data.tableDocId(workspaceId, 'employees')
          )
        ) as EmployeeRow[]
      ).filter(e => e.name && !e.archived);
      const entries = tableRows(
        await data.loadOrEmpty(
          workspaceId,
          data.tableDocId(workspaceId, 'employeeTimeEntries')
        )
      ) as TimeEntryRow[];
      const brand = str(args, 'brand', false);
      const id = str(args, 'employee_id', false);
      const back =
        typeof args.cycles_back === 'number'
          ? Math.max(0, args.cycles_back)
          : 0;
      return {
        employees: people
          .filter(e => !brand || e.brand === brand)
          .filter(e => !id || e.id === id)
          .map(e => employeeReport(e, entries, Date.now(), back)),
      };
    }
  );

  // -------------------------------------------------------- media library ---

  const libraryDoc = data.tableDocId(workspaceId, MEDIA_LIBRARY_TABLE);
  const describeFile = (row: MediaLibraryRow) => ({
    file_id: row.id,
    name: row.name,
    folder: row.folder ?? '',
    type: row.type ?? '',
    bytes: row.size ?? null,
    blob_id: row.key,
    created_at: row.createdAt ? new Date(row.createdAt).toISOString() : null,
    public_url: ctx.link(mediaFilePath(workspaceId, row)),
  });
  const libraryFile = async (fileId: string) => {
    const doc = await data.loadOrEmpty(workspaceId, libraryDoc);
    const row = tableRow(doc, fileId) as MediaLibraryRow | null;
    if (!row) throw new Error(`File ${fileId} not found in the media library`);
    return row;
  };
  const secretId = () => randomBytes(18).toString('base64url');

  define(
    'list_files',
    'List Media Library Files',
    'Lists the files of the media library (the "Arquivos" page): icons, covers, embed images and any other upload, each with its secret public link (public_url) that works without login, e.g. in Discord embeds. Filter by folder (brand) or by a text in the name.',
    {
      folder: { type: 'string' },
      query: { type: 'string' },
    },
    [],
    async args => {
      const folder = str(args, 'folder', false);
      const query = str(args, 'query', false)?.toLowerCase();
      const doc = await data.loadOrEmpty(workspaceId, libraryDoc);
      const files = (tableRows(doc) as MediaLibraryRow[])
        .filter(row => typeof row.key === 'string')
        .filter(row => folder === undefined || (row.folder ?? '') === folder)
        .filter(row => !query || (row.name ?? '').toLowerCase().includes(query))
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
        .map(describeFile);
      return { files, count: files.length };
    }
  );

  define(
    'upload_file',
    'Upload File to Media Library',
    'Adds a file to the media library from a data URL (or reuses a blob already in the workspace) and returns its secret public link, usable in Discord embeds, sites and bots. The file_id also works as a page cover (set_document_cover).',
    {
      data_url: { type: 'string', description: 'data:<mime>;base64,<data>' },
      blob_id: { type: 'string' },
      name: { type: 'string', description: 'File name, e.g. capa-pix.png' },
      folder: {
        type: 'string',
        description: 'Brand folder, e.g. "EclipSe Pay" or "Geral".',
      },
    },
    ['name'],
    async args => {
      const dataUrl = str(args, 'data_url', false);
      let key = str(args, 'blob_id', false);
      let type: string | undefined;
      let size: number | undefined;
      if (dataUrl) {
        const blob = await putBlob(dataUrl);
        key = blob.key;
        type = blob.mime;
        size = blob.size;
      }
      if (!key) throw new Error('give "data_url" or "blob_id"');
      const row: MediaLibraryRow = {
        id: secretId(),
        key,
        name: str(args, 'name')!,
        type,
        size,
        folder: str(args, 'folder', false) ?? '',
        createdAt: Date.now(),
      };
      await data.mutate(
        workspaceId,
        libraryDoc,
        userId,
        doc => tableUpsert(doc, row.id, { ...row }),
        { create: true }
      );
      return { success: true, ...describeFile(row) };
    },
    'write'
  );

  define(
    'update_file',
    'Rename or Move Library File',
    'Renames a media library file and/or moves it to another folder. The public link keeps working (only its last part, the name, changes).',
    {
      file_id: { type: 'string' },
      name: { type: 'string' },
      folder: { type: 'string' },
    },
    ['file_id'],
    async args => {
      const row = await libraryFile(str(args, 'file_id')!);
      const next = {
        ...row,
        name: str(args, 'name', false) ?? row.name,
        folder: str(args, 'folder', false) ?? row.folder ?? '',
      };
      await data.mutate(workspaceId, libraryDoc, userId, doc =>
        tableUpsert(doc, row.id, { name: next.name, folder: next.folder })
      );
      return { success: true, ...describeFile(next) };
    },
    'write'
  );

  define(
    'delete_file',
    'Delete Library File',
    'Removes a file from the media library. Its public link stops working at once (embeds that use it lose the image). Pages that use the same image as cover keep it.',
    { file_id: { type: 'string' } },
    ['file_id'],
    async args => {
      const row = await libraryFile(str(args, 'file_id')!);
      await data.mutate(workspaceId, libraryDoc, userId, doc =>
        tableDelete(doc, row.id, 'id')
      );
      return { success: true, file_id: row.id };
    },
    'write'
  );

  // ---------------------------------------------------------- collections ---

  const collectionsOf = (doc: Y.Doc) => {
    const setting = doc.getMap<unknown>('setting');
    let list = setting.get('collections');
    if (!(list instanceof Y.Array)) {
      list = new Y.Array<unknown>();
      setting.set('collections', list);
    }
    return list as Y.Array<unknown>;
  };
  type CollectionInfo = {
    id: string;
    name: string;
    rules?: { filters: unknown[] };
    allowList?: string[];
  };
  const readCollections = (doc: Y.Doc) => {
    const list = doc.getMap<unknown>('setting').get('collections');
    return (list instanceof Y.Array ? list.toJSON() : []) as CollectionInfo[];
  };

  define(
    'list_collections',
    'List Collections',
    'Lists the collections of the workspace with the documents added to each one and their filter rules.',
    {},
    [],
    async () => ({
      collections: readCollections(
        await data.loadOrEmpty(workspaceId, workspaceId)
      ).map(c => ({
        collection_id: c.id,
        name: c.name,
        doc_ids: c.allowList ?? [],
        filters: c.rules?.filters ?? [],
      })),
    })
  );

  define(
    'create_collection',
    'Create Collection',
    'Creates a collection with a list of documents. Filter rules are optional and use the client format ({type,key,method,value}).',
    {
      name: { type: 'string' },
      doc_ids: { type: 'array', items: { type: 'string' } },
      filters: { type: 'array', items: { type: 'object' } },
    },
    ['name'],
    async args => {
      const id = nanoid(21);
      await data.mutate(workspaceId, workspaceId, userId, doc => {
        collectionsOf(doc).push([
          {
            id,
            name: str(args, 'name')!,
            rules: {
              filters: Array.isArray(args.filters) ? args.filters : [],
            },
            allowList: Array.isArray(args.doc_ids)
              ? args.doc_ids.map(String)
              : [],
          },
        ]);
      });
      return { success: true, collection_id: id };
    },
    'write'
  );

  define(
    'update_collection',
    'Update Collection',
    'Renames a collection and/or replaces its documents or filter rules.',
    {
      collection_id: { type: 'string' },
      name: { type: 'string' },
      doc_ids: { type: 'array', items: { type: 'string' } },
      filters: { type: 'array', items: { type: 'object' } },
    },
    ['collection_id'],
    async args => {
      const id = str(args, 'collection_id')!;
      await data.mutate(workspaceId, workspaceId, userId, doc => {
        const all = readCollections(doc);
        const index = all.findIndex(c => c.id === id);
        if (index === -1) throw new Error('Collection not found');
        const current = all[index];
        const list = collectionsOf(doc);
        list.delete(index, 1);
        list.insert(index, [
          {
            ...current,
            name: str(args, 'name', false) ?? current.name,
            rules: Array.isArray(args.filters)
              ? { filters: args.filters }
              : (current.rules ?? { filters: [] }),
            allowList: Array.isArray(args.doc_ids)
              ? args.doc_ids.map(String)
              : (current.allowList ?? []),
          },
        ]);
      });
      return { success: true };
    },
    'write'
  );

  define(
    'delete_collection',
    'Delete Collection',
    'Deletes a collection. Its documents are kept.',
    { collection_id: { type: 'string' } },
    ['collection_id'],
    async args => {
      const id = str(args, 'collection_id')!;
      await data.mutate(workspaceId, workspaceId, userId, doc => {
        const index = readCollections(doc).findIndex(c => c.id === id);
        if (index === -1) throw new Error('Collection not found');
        collectionsOf(doc).delete(index, 1);
      });
      return { success: true };
    },
    'write'
  );

  // ------------------------------------------------------------ documents ---

  define(
    'delete_document_permanently',
    'Delete Document Permanently',
    'Removes a document for good: from the document list, from every folder, with its icon and its stored content. This cannot be undone; use trash_document to keep it recoverable.',
    { doc_id: { type: 'string' } },
    ['doc_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      if (docId === workspaceId || docId.startsWith('db$')) {
        throw new Error('This is not a page');
      }
      await data.mutate(workspaceId, workspaceId, userId, doc => {
        const pages = doc.getMap<unknown>('meta').get('pages');
        if (!(pages instanceof Y.Array)) throw new Error('Document not found');
        const index = pages
          .toArray()
          .findIndex(p => p instanceof Y.Map && p.get('id') === docId);
        if (index === -1) throw new Error('Document not found');
        pages.delete(index, 1);
      });
      const foldersDoc = data.tableDocId(workspaceId, 'folders');
      if (await data.load(workspaceId, foldersDoc)) {
        await data.mutate(workspaceId, foldersDoc, userId, doc => {
          for (const row of tableRows(doc)) {
            if (row.type === 'doc' && row.data === docId) {
              tableDelete(doc, String(row.id), 'id');
            }
          }
        });
      }
      const iconsDoc = data.tableDocId(workspaceId, 'explorerIcon');
      if (await data.load(workspaceId, iconsDoc)) {
        await data.mutate(workspaceId, iconsDoc, userId, doc => {
          tableDelete(doc, `doc:${docId}`, 'id');
        });
      }
      await models.doc.delete(workspaceId, docId);
      return { success: true };
    },
    'admin'
  );

  // ------------------------------------------------------------ favorites ---

  // Favorites are per user; the client keeps them in the workspace storage,
  // in a document named after the user.
  const favoriteDocId = `userdata$${userId}$${workspaceId}$favorite`;
  const loadFavorites = () => data.loadOrEmpty(workspaceId, favoriteDocId);

  define(
    'list_favorites',
    'List Favorites',
    'Lists the favorites of the user this credential belongs to (documents, folders, tags and collections), in order.',
    {},
    [],
    async () => ({
      favorites: (
        tableRows(await loadFavorites()) as { key: string; index: string }[]
      )
        .sort((a, b) => (a.index < b.index ? -1 : a.index > b.index ? 1 : 0))
        .map(row => {
          const [type, ...rest] = row.key.split(':');
          return { type, id: rest.join(':') };
        }),
    })
  );

  define(
    'set_favorite',
    'Add or Remove Favorite',
    'Adds or removes a favorite of the user this credential belongs to.',
    {
      type: { type: 'string', enum: ['doc', 'folder', 'tag', 'collection'] },
      id: { type: 'string' },
      favorite: { type: 'boolean' },
    },
    ['type', 'id', 'favorite'],
    async args => {
      const key = `${str(args, 'type')!}:${str(args, 'id')!}`;
      await data.mutate(
        workspaceId,
        favoriteDocId,
        userId,
        doc => {
          if (args.favorite === true) {
            const rows = tableRows(doc) as { key: string; index: string }[];
            if (rows.some(row => row.key === key)) return;
            const last =
              rows
                .map(row => row.index)
                .sort()
                .pop() ?? null;
            let index: string;
            try {
              index = orderKeyBetween(last, null);
            } catch {
              index = orderKeyBetween(null, null);
            }
            tableUpsert(doc, key, { key, index });
          } else {
            tableDelete(doc, key, 'key');
          }
        },
        { create: true }
      );
      return { success: true };
    },
    'write'
  );

  // -------------------------------------------------------------- members ---

  define(
    'list_members',
    'List Members',
    'Lists the members of the workspace with their role and status.',
    {},
    [],
    async () => {
      const rows = await db.workspaceMember.findMany({
        where: { workspaceId },
        select: {
          userId: true,
          role: true,
          state: true,
          user: { select: { name: true, email: true } },
        },
      });
      return {
        members: rows.map(row => ({
          user_id: row.userId,
          name: row.user?.name,
          email: row.user?.email,
          role: row.role,
          status: row.state,
        })),
      };
    },
    'admin'
  );

  define(
    'add_member',
    'Add Member',
    'Adds a person who already has an account on this server to the workspace, by e-mail, as collaborator or admin. No invitation e-mail is sent.',
    {
      email: { type: 'string' },
      role: { type: 'string', enum: ['collaborator', 'admin'] },
    },
    ['email'],
    async args => {
      const email = str(args, 'email')!;
      const user = await models.user.getUserByEmail(email);
      if (!user) {
        throw new Error(
          'No account with this e-mail on this server. Create the account first in the admin panel.'
        );
      }
      await models.workspaceUser.set(
        workspaceId,
        user.id,
        args.role === 'admin'
          ? WorkspaceRole.Admin
          : WorkspaceRole.Collaborator,
        { status: WorkspaceMemberStatus.Accepted, inviterId: userId }
      );
      return { success: true, user_id: user.id };
    },
    'admin'
  );

  define(
    'remove_member',
    'Remove Member',
    'Removes a member from the workspace. The owner cannot be removed.',
    { user_id: { type: 'string' } },
    ['user_id'],
    async args => {
      const target = str(args, 'user_id')!;
      const owner = await models.workspaceUser.getOwner(workspaceId);
      if (owner?.id === target) throw new Error('The owner cannot be removed');
      await models.workspaceUser.delete(workspaceId, target);
      return { success: true };
    },
    'admin'
  );

  // ------------------------------------------------------------- comments ---

  define(
    'list_comments',
    'List Comments',
    'Lists the comments of a document with their replies, author, resolved state and a text preview.',
    { doc_id: { type: 'string' } },
    ['doc_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      await canRead(docId);
      const comments = await models.comment.list(workspaceId, docId, {
        take: 100,
      });
      const preview = (content: unknown) => {
        const value = content as { preview?: unknown } | null;
        return typeof value?.preview === 'string'
          ? value.preview
          : JSON.stringify(content).slice(0, 300);
      };
      return {
        comments: comments.map(comment => ({
          comment_id: comment.id,
          user_id: comment.userId,
          resolved: comment.resolved,
          created_at: comment.createdAt,
          preview: preview(comment.content),
          replies: (comment.replies ?? []).map(reply => ({
            reply_id: reply.id,
            user_id: reply.userId,
            created_at: reply.createdAt,
            preview: preview(reply.content),
          })),
        })),
      };
    }
  );

  define(
    'resolve_comment',
    'Resolve or Reopen Comment',
    'Marks a comment as resolved, or reopens it.',
    { comment_id: { type: 'string' }, resolved: { type: 'boolean' } },
    ['comment_id', 'resolved'],
    async args => {
      const id = str(args, 'comment_id')!;
      const comment = await models.comment.get(id);
      if (!comment || comment.workspaceId !== workspaceId) {
        throw new Error('Comment not found');
      }
      await models.comment.resolve({ id, resolved: args.resolved === true });
      return { success: true };
    },
    'write'
  );

  define(
    'delete_comment',
    'Delete Comment',
    'Deletes a comment with its replies.',
    { comment_id: { type: 'string' } },
    ['comment_id'],
    async args => {
      const id = str(args, 'comment_id')!;
      const comment = await models.comment.get(id);
      if (!comment || comment.workspaceId !== workspaceId) {
        throw new Error('Comment not found');
      }
      await models.comment.delete(id);
      return { success: true };
    },
    'write'
  );

  return tools;
}
