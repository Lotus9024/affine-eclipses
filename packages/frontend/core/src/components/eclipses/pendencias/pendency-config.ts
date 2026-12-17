// EclipSes: configuration of a "Pendências" page, editable in the board's
// settings dialog. Saved as JSON in `docProperties.eclipsesPendencyConfig` of
// the pendências page (synced with the workspace, read by the MCP too). For
// each column of the page's database: shown at the top of a ticket page, asked
// in "Nova pendência", required, and the order (the array order). Responsável
// and Status are always shown, asked and required. Without a saved
// configuration the defaults come from the column names (see `defaultConfig`).
import {
  type DocProperties,
  WorkspaceDBService,
} from '@affine/core/modules/db';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import { useCallback, useMemo } from 'react';

export type PendencyColumn = {
  id: string;
  type: string;
  name: string;
  data?: Record<string, unknown>;
};

export type PendencyFieldConfig = {
  /** column id */
  id: string;
  top: boolean;
  ask: boolean;
  required: boolean;
};

export type PendencyConfig = { version: 1; fields: PendencyFieldConfig[] };

// EclipSes: "Voltar para" is a person (like Responsável) but not locked
export type PendencyFieldRole = 'responsible' | 'status' | 'returnTo';

export type PendencyField = PendencyFieldConfig & {
  column: PendencyColumn;
  role?: PendencyFieldRole;
  /** Responsável and Status: always shown, asked and required */
  locked: boolean;
};

export const normalizeColumnName = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

export const isStatusColumn = (c: { type?: string; name?: string }) =>
  c.type === 'select' && normalizeColumnName(c.name ?? '') === 'status';

export const isResponsibleColumn = (c: { name?: string }) =>
  normalizeColumnName(c.name ?? '') === 'responsavel';

// EclipSes: "Voltar para" — a person picker (pendencyAssignments.returnTo*)
export const isReturnToColumn = (c: { type?: string; name?: string }) =>
  (c.type === 'select' || c.type === 'rich-text') &&
  normalizeColumnName(c.name ?? '') === 'voltar para';

export const roleOf = (c: PendencyColumn): PendencyFieldRole | undefined =>
  isStatusColumn(c)
    ? 'status'
    : isResponsibleColumn(c)
      ? 'responsible'
      : isReturnToColumn(c)
        ? 'returnTo'
        : undefined;

/** EclipSes: Responsável and Status are always shown, asked and required */
export const isLockedRole = (role?: PendencyFieldRole) =>
  role === 'responsible' || role === 'status';

/** columns that can be shown / asked (the title is the ticket itself) */
export const editableColumns = (columns: PendencyColumn[]) =>
  columns.filter(c => c.type !== 'title' && c.id !== 'title');

// the "parte inicial" of every ticket page (all brands); MM / Pay suporte also
// have Transação and Sub conta (Buxx has no such columns, so they never show)
const TOP_DEFAULT = [
  'responsavel',
  'status',
  'ticket de suporte',
  'tipo',
  'voltar para',
  'transacao',
  'sub conta',
];
// Pay formulários (a base with "Volumetria"): the form's own fields
const FORM_TOP = [
  'responsavel',
  'status',
  'ticket de suporte',
  'usuarios',
  'volumetria',
  'transacoes',
  'meds',
  'outras infos',
  'imagens',
];
const ASK_DEFAULT = [
  'responsavel',
  'status',
  'urgencia',
  'prioridade',
  'tipo',
  'usuario',
  'cliente',
];
const FORM_ASK = [
  'responsavel',
  'status',
  'usuarios',
  'volumetria',
  'transacoes',
  'meds',
  'outras infos',
];

/** default configuration of a base, from the names of its columns */
export const defaultConfig = (columns: PendencyColumn[]): PendencyConfig => {
  const list = editableColumns(columns);
  const isForm = list.some(c => normalizeColumnName(c.name) === 'volumetria');
  const top = isForm ? FORM_TOP : TOP_DEFAULT;
  const ask = isForm ? FORM_ASK : ASK_DEFAULT;
  const rank = (c: PendencyColumn) => {
    const index = top.indexOf(normalizeColumnName(c.name));
    return index === -1 ? 999 : index;
  };
  const sorted = list
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i)
    .map(({ c }) => c);
  return {
    version: 1,
    fields: sorted.map(c => {
      const name = normalizeColumnName(c.name);
      const locked = isLockedRole(roleOf(c));
      return {
        id: c.id,
        top: locked || top.includes(name),
        ask: locked || ask.includes(name),
        required: locked,
      };
    }),
  };
};

export const parseConfig = (raw?: string | null): PendencyConfig | null => {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PendencyConfig>;
    if (!value || !Array.isArray(value.fields)) return null;
    return {
      version: 1,
      fields: value.fields
        .filter(f => f && typeof f.id === 'string')
        .map(f => ({
          id: f.id,
          top: !!f.top,
          ask: !!f.ask,
          required: !!f.required,
        })),
    };
  } catch {
    return null;
  }
};

/**
 * Every editable column with its settings, in the configured order. Columns
 * the saved configuration does not know (added later) come last, hidden.
 */
export const resolveFields = (
  columns: PendencyColumn[],
  saved: PendencyConfig | null
): PendencyField[] => {
  const list = editableColumns(columns);
  const config = saved ?? defaultConfig(columns);
  const byId = new Map(list.map(c => [c.id, c]));
  const seen = new Set<string>();
  const fields: PendencyField[] = [];
  const push = (column: PendencyColumn, f?: PendencyFieldConfig) => {
    seen.add(column.id);
    const role = roleOf(column);
    const locked = isLockedRole(role);
    fields.push({
      id: column.id,
      column,
      role,
      locked,
      top: locked || !!f?.top,
      ask: locked || !!f?.ask,
      required: locked || !!f?.required,
    });
  };
  for (const f of config.fields) {
    const column = byId.get(f.id);
    if (column && !seen.has(column.id)) push(column, f);
  }
  for (const column of list) {
    if (!seen.has(column.id)) push(column);
  }
  return fields;
};

export const toConfig = (fields: PendencyField[]): PendencyConfig => ({
  version: 1,
  fields: fields.map(({ id, top, ask, required, locked }) => ({
    id,
    top: locked || top,
    ask: locked || ask,
    required: locked || required,
  })),
});

/** the saved configuration of a pendências page (null: defaults) */
export const usePendencyConfig = (docId: string | undefined) => {
  const dbService = useService(WorkspaceDBService);
  const props = useLiveData(
    useMemo(
      () =>
        docId
          ? LiveData.from(dbService.db.docProperties.get$(docId), null)
          : null,
      [dbService, docId]
    )
  ) as DocProperties | null;
  const raw = props?.eclipsesPendencyConfig;
  const config = useMemo(() => parseConfig(raw), [raw]);
  const kind = props?.eclipsesKind;

  const save = useCallback(
    (next: PendencyConfig) => {
      if (!docId) return;
      const value = JSON.stringify(next);
      const table = dbService.db.docProperties;
      if (table.get(docId)) {
        table.update(docId, { eclipsesPendencyConfig: value });
      } else {
        table.create({ id: docId, eclipsesPendencyConfig: value });
      }
    },
    [dbService, docId]
  );

  return { config, kind, save };
};
