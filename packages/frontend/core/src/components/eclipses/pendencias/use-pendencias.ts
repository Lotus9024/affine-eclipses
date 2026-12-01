// EclipSes: "Pendências" pages — read and write the page's own database block
// (the first `affine:database` with a "Status" select) through blocksuite.
import { deleteRows, updateCell } from '@blocksuite/affine/blocks/database';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import { type Store, Text } from '@blocksuite/affine/store';
import { useCallback, useEffect, useMemo, useState } from 'react';

export type SelectOption = { id: string; value: string; color: string };

type Column = {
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
};

export type PendencyBoard = {
  databaseId: string;
  model: DatabaseBlockModel;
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
      };
    });
    return {
      databaseId: model.id,
      model,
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

  return { board, setStatus, setResponsibleText, createRow, deleteRow };
}

export type PendencyDraft = {
  title: string;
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
