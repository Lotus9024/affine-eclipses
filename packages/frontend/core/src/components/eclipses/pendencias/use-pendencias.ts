// EclipSes: "Pendências" pages — read and write the page's own database block
// (the first `affine:database` with a "Status" select) through blocksuite.
import {
  DatabaseBlockDataSource,
  deleteRows,
  getTagColor,
  updateCell,
  updateProperty,
} from '@blocksuite/affine/blocks/database';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import { type Store, Text } from '@blocksuite/affine/store';
import { useCallback, useEffect, useMemo, useState } from 'react';

export type SelectOption = { id: string; value: string; color: string };

export type Column = {
  id: string;
  type: string;
  name: string;
  data: Record<string, unknown>;
};

export type PendencyRow = {
  id: string;
  /** position in the database (stable order inside a group) */
  index: number;
  title: string;
  /** the title is a reference to a doc (the ticket page) */
  docRefId?: string;
  client: string;
  statusId?: string;
  urgencyId?: string;
  typeId?: string;
  /** text of the "Responsável" cell */
  responsibleText: string;
  /** EclipSes: name in the "Voltar para" cell (option name or text) */
  returnToText: string;
};

export type PendencyBoard = {
  databaseId: string;
  model: DatabaseBlockModel;
  /** EclipSes: every column of the base (for the configuration) */
  columns: Column[];
  statusOptions: SelectOption[];
  urgencyOptions: SelectOption[];
  typeOptions: SelectOption[];
  rows: PendencyRow[];
};

export const normalizeName = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

const findColumn = (columns: Column[], names: string[], type?: string) =>
  columns.find(
    c =>
      names.includes(normalizeName(c.name ?? '')) && (!type || c.type === type)
  );

const optionsOf = (column?: Column): SelectOption[] =>
  Array.isArray(column?.data?.options)
    ? (column.data.options as SelectOption[]).filter(o => o && o.id)
    : [];

const cellText = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    return String((value as { toString(): string }).toString());
  }
  return '';
};

const isStatusColumn = (c: Column) =>
  c.type === 'select' && normalizeName(c.name ?? '') === 'status';

type Delta = { insert?: unknown; attributes?: Record<string, unknown> };

/** The page's pendências database, kept up to date with every change */
export function usePendencyBoard(doc: Store | undefined | null) {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!doc) return;
    let frame = 0;
    const bump = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setVersion(v => v + 1);
      });
    };
    const spaceDoc = doc.spaceDoc;
    spaceDoc.on('update', bump);
    const sub = doc.slots.blockUpdated.subscribe(bump);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      spaceDoc.off('update', bump);
      sub.unsubscribe();
    };
  }, [doc]);

  const board = useMemo<PendencyBoard | null>(() => {
    if (!doc) return null;
    const model = doc
      .getBlocksByFlavour('affine:database')
      .map(block => block.model as DatabaseBlockModel)
      .find(m => (m.props.columns as Column[]).some(isStatusColumn));
    if (!model) return null;
    const columns = model.props.columns as Column[];
    const status = columns.find(isStatusColumn);
    const urgency = findColumn(columns, ['urgencia', 'prioridade'], 'select');
    const type = findColumn(columns, ['tipo'], 'select');
    const client = findColumn(columns, ['usuario', 'cliente']);
    const responsible = findColumn(columns, ['responsavel']);
    const returnTo = findColumn(columns, ['voltar para']);
    const cells = model.props.cells ?? {};
    const rows: PendencyRow[] = model.children.map((child, index) => {
      const rowCells = cells[child.id] ?? {};
      const value = (column?: Column) =>
        column ? rowCells[column.id]?.value : undefined;
      const select = (column?: Column) => {
        const v = value(column);
        return typeof v === 'string' && v ? v : undefined;
      };
      const text = (child as { props?: { text?: Text } }).props?.text;
      let docRefId: string | undefined;
      try {
        const deltas = (text?.toDelta?.() ?? []) as Delta[];
        const ref = deltas.find(d => d.attributes?.reference)?.attributes
          ?.reference as { pageId?: string } | undefined;
        docRefId = ref?.pageId;
      } catch {
        docRefId = undefined;
      }
      return {
        id: child.id,
        index,
        title: text?.toString() ?? '',
        docRefId,
        client: cellText(value(client)).trim(),
        statusId: select(status),
        urgencyId: select(urgency),
        typeId: select(type),
        responsibleText: cellText(value(responsible)).trim(),
        returnToText: personCellText(returnTo, value(returnTo)),
      };
    });
    return {
      databaseId: model.id,
      model,
      columns: columns.map(c => ({ ...c, data: c.data ?? {} })),
      statusOptions: optionsOf(status),
      urgencyOptions: optionsOf(urgency),
      typeOptions: optionsOf(type),
      rows,
    };
    // `version` re-reads the database after any change of the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version]);

  const setStatus = useCallback(
    (rowId: string, optionId: string) => {
      if (!board || !doc || doc.readonly) return;
      const columns = board.model.props.columns as Column[];
      const status = columns.find(isStatusColumn);
      if (!status) return;
      const option = board.statusOptions.find(o => o.id === optionId);
      const resolvedAt = findColumn(columns, ['resolvida em'], 'date');
      doc.transact(() => {
        updateCell(board.model, rowId, {
          columnId: status.id,
          value: optionId,
        });
        if (resolvedAt && isResolved(option)) {
          updateCell(board.model, rowId, {
            columnId: resolvedAt.id,
            value: Date.now(),
          });
        }
      });
    },
    [board, doc]
  );

  const setResponsibleText = useCallback(
    (rowId: string, name: string) => {
      if (!board || !doc || doc.readonly) return;
      const columns = board.model.props.columns as Column[];
      const responsible = findColumn(columns, ['responsavel']);
      if (!responsible || responsible.type !== 'rich-text') return;
      updateCell(board.model, rowId, {
        columnId: responsible.id,
        value: new Text(name),
      });
    },
    [board, doc]
  );

  /** EclipSes: writes the name of the "Voltar para" person in its cell */
  const setReturnToText = useCallback(
    (rowId: string, name: string) => {
      if (!board || !doc || doc.readonly) return;
      const columns = board.model.props.columns as Column[];
      const returnTo = findColumn(columns, ['voltar para']);
      if (!returnTo) return;
      writePersonCell(board.model, rowId, returnTo.id, name);
    },
    [board, doc]
  );

  /** adds a row at the top of the database; returns its id */
  const createRow = useCallback(
    (draft: PendencyDraft) => {
      if (!board || !doc || doc.readonly) return null;
      const columns = board.model.props.columns as Column[];
      const status = columns.find(isStatusColumn);
      const urgency = findColumn(columns, ['urgencia', 'prioridade'], 'select');
      const type = findColumn(columns, ['tipo'], 'select');
      const client = findColumn(columns, ['usuario', 'cliente']);
      const created: string[] = [];
      doc.transact(() => {
        // a row with a ticket page links it through its title
        const reference = {
          type: 'LinkedPage',
          pageId: draft.docRefId,
        };
        const delta: unknown = [{ insert: ' ', attributes: { reference } }];
        const text = draft.docRefId
          ? new Text(delta as ConstructorParameters<typeof Text>[0])
          : new Text(draft.title);
        const rowId = doc.addBlock(
          'affine:paragraph',
          { text },
          board.model,
          0
        );
        created.push(rowId);
        const set = (column: Column | undefined, value: unknown) => {
          if (!column || value === undefined || value === '') return;
          updateCell(board.model, rowId, {
            columnId: column.id,
            value,
          });
        };
        set(status, draft.statusId ?? board.statusOptions[0]?.id);
        set(urgency, draft.urgencyId);
        set(type, draft.typeId);
        if (client && draft.client) {
          set(
            client,
            client.type === 'rich-text' ? new Text(draft.client) : draft.client
          );
        }
        // EclipSes: the other fields asked in "Nova pendência" (by column id)
        for (const [columnId, raw] of Object.entries(draft.cells ?? {})) {
          const column = columns.find(c => c.id === columnId);
          if (!column || column === status) continue;
          set(column, cellValueOf(column, raw));
        }
      });
      return created[0] ?? null;
    },
    [board, doc]
  );

  const deleteRow = useCallback(
    (rowId: string) => {
      if (!board || !doc || doc.readonly) return;
      const block = doc.getBlock(rowId)?.model;
      if (!block) return;
      doc.transact(() => {
        deleteRows(board.model, [rowId]);
        doc.deleteBlock(block);
      });
    },
    [board, doc]
  );

  /** EclipSes: a new column of the base (settings dialog); returns its id */
  const addColumn = useCallback(
    (type: string, name: string) => {
      if (!board || !doc || doc.readonly) return null;
      const source = new DatabaseBlockDataSource(board.model);
      return source.propertyAdd('end', { type, name }) ?? null;
    },
    [board, doc]
  );

  /** EclipSes: replaces the options of a select column (settings dialog) */
  const setColumnOptions = useCallback(
    (columnId: string, options: SelectOption[]) => {
      if (!board || !doc || doc.readonly) return;
      updateProperty(board.model, columnId, column => ({
        data: { ...column.data, options },
      }));
    },
    [board, doc]
  );

  return {
    board,
    setStatus,
    setResponsibleText,
    setReturnToText,
    createRow,
    deleteRow,
    addColumn,
    setColumnOptions,
  };
}

/**
 * EclipSes: the name a person cell holds ("Voltar para"): the option name of
 * a select (older bases) or the text.
 */
export const personCellText = (
  column: Pick<Column, 'type' | 'data'> | undefined,
  value: unknown
): string => {
  if (!column) return '';
  if (column.type === 'select') {
    if (typeof value !== 'string' || !value) return '';
    const option = (
      Array.isArray(column.data?.options)
        ? (column.data.options as SelectOption[])
        : []
    ).find(o => o && o.id === value);
    return (option?.value ?? '').trim();
  }
  return cellText(value).trim();
};

/**
 * EclipSes: writes a person's name in a cell ("Voltar para"): text in a
 * rich-text column; in a select column the option with that name (created
 * when missing — existing options are never removed). Empty clears it.
 */
export function writePersonCell(
  model: DatabaseBlockModel,
  rowId: string,
  columnId: string,
  name: string
) {
  const column = (model.props.columns as Column[]).find(c => c.id === columnId);
  if (!column) return;
  if (column.type === 'rich-text') {
    updateCell(model, rowId, { columnId, value: new Text(name) });
    return;
  }
  if (column.type !== 'select') return;
  if (!name.trim()) {
    updateCell(model, rowId, { columnId, value: undefined });
    return;
  }
  const options = Array.isArray(column.data?.options)
    ? (column.data.options as SelectOption[]).filter(o => o && o.id)
    : [];
  const existing = options.find(o => sameName(o.value, name));
  const option = existing ?? newOption(name.trim());
  model.store.transact(() => {
    if (!existing) {
      updateProperty(model, columnId, current => ({
        data: { ...current.data, options: [...options, option] },
      }));
    }
    updateCell(model, rowId, { columnId, value: option.id });
  });
}

/**
 * EclipSes: the value a cell stores for what the "Nova pendência" form holds
 * (string for text/link, option id(s), timestamp, boolean).
 */
export const cellValueOf = (column: Column, raw: unknown): unknown => {
  if (raw === undefined || raw === null || raw === '') return undefined;
  switch (column.type) {
    case 'rich-text':
      return typeof raw === 'string' ? new Text(raw) : undefined;
    case 'checkbox':
      return raw === true;
    case 'number': {
      const n = typeof raw === 'number' ? raw : Number(raw);
      return Number.isFinite(n) ? n : undefined;
    }
    case 'date':
      return typeof raw === 'number' ? raw : undefined;
    case 'multi-select':
      return Array.isArray(raw) && raw.length ? raw : undefined;
    default:
      return raw;
  }
};

/** EclipSes: a new select option with a tag color */
export const newOption = (value: string): SelectOption => ({
  id: crypto.randomUUID(),
  value,
  color: getTagColor(),
});

/**
 * EclipSes: "Criar base de pendências" — a database block at the end of the
 * page with the default columns. Returns the database id.
 */
export function createPendencyBase(doc: Store) {
  if (doc.readonly) return null;
  const note =
    doc.getBlocksByFlavour('affine:note')[0]?.model ??
    (doc.root
      ? doc.getBlock(doc.addBlock('affine:note', {}, doc.root.id))?.model
      : null);
  if (!note) return null;
  let databaseId: string | null = null;
  doc.transact(() => {
    databaseId = doc.addBlock(
      'affine:database',
      { title: new Text('Pendências') },
      note.id
    );
    const model = doc.getBlock(databaseId)?.model as
      | DatabaseBlockModel
      | undefined;
    if (!model) return;
    const source = new DatabaseBlockDataSource(model);
    source.viewManager.viewAdd('table');
    const add = (type: string, name: string, options?: string[]) => {
      const id = source.propertyAdd('end', { type, name });
      if (id && options) {
        updateProperty(model, id, column => ({
          data: { ...column.data, options: options.map(newOption) },
        }));
      }
    };
    add('select', 'Status', ['Nova', 'Atualizada', 'Respondida', 'Resolvida']);
    add('rich-text', 'Responsável');
    add('select', 'Urgência', ['Alta', 'Média', 'Baixa']);
    add('select', 'Tipo', []);
    add('link', 'Ticket de suporte');
    // EclipSes: a person (picked like Responsável); the cell holds the name
    add('rich-text', 'Voltar para');
    add('date', 'Resolvida em');
  });
  return databaseId;
}

export type PendencyDraft = {
  title: string;
  /** EclipSes: other asked fields, by column id (raw form values) */
  cells?: Record<string, unknown>;
  /** the ticket page of the row (its title becomes a link to it) */
  docRefId?: string;
  client?: string;
  statusId?: string;
  urgencyId?: string;
  typeId?: string;
};

export const isResolved = (option?: SelectOption) =>
  !!option && normalizeName(option.value) === 'resolvida';

export const sameName = (a?: string | null, b?: string | null) =>
  !!a && !!b && normalizeName(a) === normalizeName(b);

type DatabaseElement = HTMLElement & {
  dataViewRootLogic?: {
    value?: {
      currentView$?: { value?: { view?: unknown } };
      openDetailPanel?: (ops: { view: unknown; rowId: string }) => void;
    };
  };
};

export const databaseElement = (databaseId: string) =>
  document.querySelector<DatabaseElement>(
    `affine-database[data-block-id="${CSS.escape(databaseId)}"]`
  );

/**
 * Opens a database row's detail (the same peek the table's "expand" opens).
 * Uses the database block on the page; returns false when it is not there.
 */
export function openRowDetail(databaseId: string, rowId: string) {
  const logic = databaseElement(databaseId)?.dataViewRootLogic?.value;
  const view = logic?.currentView$?.value?.view;
  if (!logic?.openDetailPanel || !view) return false;
  logic.openDetailPanel({ view, rowId });
  return true;
}
