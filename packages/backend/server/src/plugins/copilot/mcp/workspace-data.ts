// EclipSes: generic read/write access to the Yjs documents of a workspace, so
// the MCP server can change anything the client stores: folders and their
// order, icons, tags, trash, document properties and raw documents.
import { Injectable } from '@nestjs/common';
import * as Y from 'yjs';

import { EventBus } from '../../../base';
import { PgWorkspaceDocStorageAdapter } from '../../../core/doc';

export const DELETED_FLAG = '$$DELETED';

/** Workspace DB tables written by the client, with their primary key field. */
export const WORKSPACE_TABLE_KEYS: Record<string, string> = {
  folders: 'id',
  docProperties: 'id',
  docCustomPropertyInfo: 'id',
  pinnedCollections: 'collectionId',
  explorerIcon: 'id',
  mediaLibrary: 'id',
  employees: 'id',
  employeeTimeEntries: 'id',
  employeeAgenda: 'id',
  employeeAgendaChecks: 'id',
  pendencyAssignments: 'id',
};

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export type RawPatchOperation = {
  op: 'set' | 'delete' | 'insert' | 'remove' | 'text';
  path: (string | number)[];
  value?: JsonValue;
  values?: JsonValue[];
  index?: number;
  length?: number;
  /** 'json' stores plain values; 'y' converts objects/arrays to shared types. */
  as?: 'json' | 'y';
  /** Text formatting of an insert into a text (bold, link, doc reference…). */
  attributes?: Record<string, JsonValue>;
  /** Kind of a top-level type that does not exist yet. */
  root_type?: 'map' | 'array' | 'text';
};

type RootKind = 'map' | 'array' | 'text';
type SharedType = Y.Map<unknown> | Y.Array<unknown> | Y.Text;

function toUint8Array(bin: Uint8Array | Buffer): Uint8Array {
  return new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength);
}

function rootKind(type: Y.AbstractType<unknown>): RootKind {
  if (type instanceof Y.Map) return 'map';
  if (type instanceof Y.Text) return 'text';
  if (type instanceof Y.Array) return 'array';
  // A top-level type loaded from an update has no concrete class yet.
  const untyped = type as unknown as {
    _map?: Map<string, unknown>;
    _start?: UntypedItem | null;
  };
  if (untyped._map && untyped._map.size > 0) return 'map';
  let item = untyped._start ?? null;
  const hasItems = !!item;
  while (item) {
    const name = item.content?.constructor?.name;
    if (
      name === 'ContentString' ||
      name === 'ContentFormat' ||
      name === 'ContentEmbed'
    ) {
      return 'text';
    }
    item = item.right ?? null;
  }
  return hasItems ? 'array' : 'map';
}

type UntypedItem = {
  content?: { constructor?: { name?: string } };
  right?: UntypedItem | null;
};

function getRoot(
  doc: Y.Doc,
  name: string,
  fallback: RootKind = 'map'
): SharedType {
  const existing = doc.share.get(name);
  const kind = existing
    ? rootKind(existing as unknown as Y.AbstractType<unknown>)
    : fallback;
  if (kind === 'array') return doc.getArray(name);
  if (kind === 'text') return doc.getText(name);
  return doc.getMap(name);
}

export function toShared(value: JsonValue): unknown {
  if (Array.isArray(value)) {
    const array = new Y.Array<unknown>();
    array.push(value.map(toShared));
    return array;
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === '$text') {
      return new Y.Text(String(value.$text ?? ''));
    }
    const map = new Y.Map<unknown>();
    for (const key of keys) {
      map.set(key, toShared(value[key]));
    }
    return map;
  }
  return value;
}

export function docToJSON(doc: Y.Doc): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of doc.share.keys()) {
    out[name] = getRoot(doc, name).toJSON();
  }
  return out;
}

function resolve(
  doc: Y.Doc,
  path: (string | number)[],
  fallback?: RootKind
): unknown {
  if (!path.length) throw new Error('path must not be empty');
  let current: unknown = getRoot(doc, String(path[0]), fallback);
  for (const segment of path.slice(1)) {
    if (current instanceof Y.Map) {
      current = current.get(String(segment));
    } else if (current instanceof Y.Array) {
      current = current.get(Number(segment));
    } else {
      throw new Error(
        `path segment "${segment}" does not point inside a map or an array`
      );
    }
    if (current === undefined) {
      throw new Error(`path segment "${segment}" not found`);
    }
  }
  return current;
}

export function applyRawOperation(doc: Y.Doc, operation: RawPatchOperation) {
  const { op, path } = operation;
  const convert = (value: JsonValue) =>
    operation.as === 'y' ? toShared(value) : value;

  if (op === 'text') {
    const target = resolve(doc, path, 'text');
    if (!(target instanceof Y.Text)) throw new Error('target is not a text');
    target.delete(0, target.length);
    target.insert(0, String(operation.value ?? ''));
    return;
  }

  if (op === 'insert' || op === 'remove') {
    const target = resolve(doc, path, operation.root_type ?? 'array');
    if (target instanceof Y.Array) {
      if (op === 'insert') {
        const values = (operation.values ?? []).map(convert);
        const index = operation.index ?? target.length;
        target.insert(Math.min(index, target.length), values);
      } else {
        target.delete(operation.index ?? 0, operation.length ?? 1);
      }
      return;
    }
    if (target instanceof Y.Text) {
      if (op === 'insert') {
        target.insert(
          operation.index ?? target.length,
          String(operation.value ?? ''),
          operation.attributes as Record<string, unknown> | undefined
        );
      } else {
        target.delete(operation.index ?? 0, operation.length ?? 1);
      }
      return;
    }
    throw new Error('target is not an array or a text');
  }

  if (path.length < 2) {
    throw new Error(`"${op}" needs a path with a key inside a top-level type`);
  }
  const parent = resolve(doc, path.slice(0, -1), operation.root_type ?? 'map');
  const last = path[path.length - 1];
  if (parent instanceof Y.Map) {
    if (op === 'delete') parent.delete(String(last));
    else parent.set(String(last), convert(operation.value ?? null));
    return;
  }
  if (parent instanceof Y.Array) {
    const index = Number(last);
    if (op === 'delete') {
      parent.delete(index, 1);
    } else {
      if (index < parent.length) parent.delete(index, 1);
      parent.insert(Math.min(index, parent.length), [
        convert(operation.value ?? null),
      ]);
    }
    return;
  }
  throw new Error('parent of the path is not a map or an array');
}

export function tableRows(doc: Y.Doc): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  for (const key of doc.share.keys()) {
    const root = getRoot(doc, key);
    if (!(root instanceof Y.Map)) continue;
    if (root.get(DELETED_FLAG) || root.size === 0) continue;
    rows.push(root.toJSON());
  }
  return rows;
}

export function tableRow(
  doc: Y.Doc,
  key: string
): Record<string, unknown> | null {
  if (!doc.share.has(key)) return null;
  const root = getRoot(doc, key);
  if (!(root instanceof Y.Map) || root.get(DELETED_FLAG) || root.size === 0) {
    return null;
  }
  return root.toJSON();
}

export function tableUpsert(
  doc: Y.Doc,
  key: string,
  data: Record<string, unknown>
) {
  const row = doc.getMap<unknown>(key);
  for (const [field, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (value === null) row.delete(field);
    else row.set(field, value);
  }
  row.delete(DELETED_FLAG);
}

export function tableDelete(doc: Y.Doc, key: string, keyField: string) {
  if (!doc.share.has(key)) return false;
  const row = doc.getMap<unknown>(key);
  for (const field of [...row.keys()]) {
    if (field !== keyField && field !== DELETED_FLAG) row.delete(field);
  }
  row.set(DELETED_FLAG, true);
  return true;
}

@Injectable()
export class WorkspaceMcpData {
  constructor(
    private readonly storage: PgWorkspaceDocStorageAdapter,
    private readonly event: EventBus
  ) {}

  tableDocId(workspaceId: string, table: string) {
    return `db$${workspaceId}$${table}`;
  }

  async load(workspaceId: string, docId: string): Promise<Y.Doc | null> {
    const record = await this.storage.getDoc(workspaceId, docId);
    if (!record?.bin) return null;
    const doc = new Y.Doc();
    Y.applyUpdate(doc, toUint8Array(record.bin));
    return doc;
  }

  /** Loads a document (empty when it does not exist yet). */
  async loadOrEmpty(workspaceId: string, docId: string): Promise<Y.Doc> {
    return (await this.load(workspaceId, docId)) ?? new Y.Doc();
  }

  /**
   * Applies `change` to the document and stores the resulting update, which is
   * also broadcast to connected clients.
   */
  async mutate<T>(
    workspaceId: string,
    docId: string,
    editorId: string,
    change: (doc: Y.Doc) => T,
    options: { create?: boolean } = {}
  ): Promise<T> {
    const record = await this.storage.getDoc(workspaceId, docId);
    if (!record?.bin && !options.create) {
      throw new Error(`Document ${docId} not found in this workspace`);
    }
    const doc = new Y.Doc();
    if (record?.bin) Y.applyUpdate(doc, toUint8Array(record.bin));
    const before = Y.encodeStateVector(doc);

    let result!: T;
    doc.transact(() => {
      result = change(doc);
    });

    const update = Y.encodeStateAsUpdate(doc, before);
    // an update with no structs and no deletions is 2 bytes long
    if (update.byteLength > 2) {
      const timestamp = await this.storage.pushDocUpdates(
        workspaceId,
        docId,
        [update],
        editorId
      );
      this.event.emit('doc.updates.pushed', {
        spaceType: 'workspace',
        spaceId: workspaceId,
        docId,
        updates: [update],
        timestamp,
        editor: editorId,
      });
    }
    return result;
  }
}

// EclipSes: default icon of the sub-pages of a page (`docProperties.
// eclipsesChildIcon`, JSON of the icon the explorerIcon table stores). Set in
// the app (sidebar configuration mode) or with the MCP tool set_child_icon.

/** the default sub-page icon saved on a page (null when none or unreadable) */
export function parseChildIcon(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const icon = JSON.parse(raw) as Record<string, unknown> | null;
    if (!icon || typeof icon !== 'object') return null;
    if (icon.type === 'emoji' && icon.unicode) return icon;
    if (icon.type === 'affine-icon' && icon.name) return icon;
    if (icon.type === 'image' && icon.url) return icon;
    return null;
  } catch {
    return null;
  }
}

/**
 * gives a just-created sub-page the default icon of its parent page; a page
 * that already has an icon keeps it. Returns the icon applied, if any.
 */
export async function applyChildIcon(
  data: WorkspaceMcpData,
  workspaceId: string,
  userId: string,
  parentId: string,
  childId: string
) {
  if (!parentId || !childId || parentId === childId) return null;
  const properties = await data.loadOrEmpty(
    workspaceId,
    data.tableDocId(workspaceId, 'docProperties')
  );
  const icon = parseChildIcon(
    tableRow(properties, parentId)?.eclipsesChildIcon
  );
  if (!icon) return null;
  const key = `doc:${childId}`;
  return data.mutate(
    workspaceId,
    data.tableDocId(workspaceId, 'explorerIcon'),
    userId,
    doc => {
      if (tableRow(doc, key)) return null;
      tableUpsert(doc, key, { id: key, icon });
      return icon;
    },
    { create: true }
  );
}
