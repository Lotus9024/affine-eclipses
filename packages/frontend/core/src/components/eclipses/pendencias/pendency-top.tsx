// EclipSes: the top of a pendência ticket page (the row fields shown by
// doc-info's DocDatabaseBacklinkInfo). When the row belongs to the base of a
// "Pendências" page, only the fields configured as "mostrar no topo" show, in
// the configured order, and "Responsável" is a person picker that works like
// the board's "Enviar para" (pendencyAssignments + the "Responsável" cell).
// EclipSes: "Voltar para" is a person picker too (same people and look),
// stored in pendencyAssignments.returnTo* with the name in its cell.
import { Menu, PropertyValue } from '@affine/component';
import { updateCell } from '@blocksuite/affine/blocks/database';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import { type Store, Text } from '@blocksuite/affine/store';
import { useLiveData } from '@toeverything/infra';
import { useCallback, useMemo } from 'react';

import * as styles from './pendencias-panel.css';
import {
  isStatusColumn,
  type PendencyColumn,
  resolveFields,
  usePendencyConfig,
} from './pendency-config';
import {
  OwnerAvatar,
  ownerName,
  PeopleMenuItems,
  type Target,
  usePendencyPeople,
} from './pendency-people';
import { type Column, personCellText, writePersonCell } from './use-pendencias';

type TopCell = {
  id: string;
  property: {
    name$: { value: string | undefined };
    type$: { value: string | undefined };
  };
};

export type PendencyTop = {
  /** property ids to show, in order */
  order: string[];
  required: Set<string>;
  responsibleId?: string;
  /** EclipSes: the "Voltar para" column (a person picker) */
  returnToId?: string;
};

/**
 * The fields to show at the top of a ticket page for a row of database
 * `databaseDocId`, or null when that page is not a "Pendências" page (the row
 * then shows every field, as AFFiNE does).
 */
export const usePendencyTop = (
  databaseDocId: string | undefined,
  cells: TopCell[] | undefined
): PendencyTop | null => {
  const { config, kind } = usePendencyConfig(databaseDocId);
  return useMemo(() => {
    if (kind !== 'pendencias' || !cells?.length) return null;
    const columns: PendencyColumn[] = cells.map(cell => ({
      id: cell.id,
      name: cell.property.name$.value ?? '',
      type: cell.property.type$.value ?? '',
    }));
    // only the base of the board (the database with a "Status" select)
    if (!columns.some(isStatusColumn)) return null;
    const fields = resolveFields(columns, config).filter(f => f.top);
    return {
      order: fields.map(f => f.id),
      required: new Set(fields.filter(f => f.required).map(f => f.id)),
      responsibleId: fields.find(f => f.role === 'responsible')?.id,
      returnToId: fields.find(f => f.role === 'returnTo')?.id,
    };
  }, [cells, config, kind]);
};

/**
 * "Responsável" at the top of a ticket page: picking someone sends it.
 * EclipSes: with `role="returnTo"` it is "Voltar para" (same people).
 */
export const PendencyResponsibleValue = ({
  databaseDocId,
  databaseId,
  rowId,
  columnId,
  store,
  value$,
  role = 'responsible',
}: {
  databaseDocId: string;
  databaseId: string;
  rowId: string;
  columnId: string;
  store: Store;
  value$: Parameters<typeof useLiveData>[0];
  role?: 'responsible' | 'returnTo';
}) => {
  const raw = useLiveData(value$) as unknown;
  const people = usePendencyPeople(databaseDocId);
  const readonly = store.readonly;
  const model = store.getBlock(databaseId)?.model as
    | DatabaseBlockModel
    | undefined;
  const column = (model?.props.columns as Column[] | undefined)?.find(
    c => c.id === columnId
  );
  const text =
    role === 'returnTo'
      ? personCellText(column, raw)
      : (raw === null || raw === undefined
          ? ''
          : typeof raw === 'string'
            ? raw
            : String((raw as { toString(): string }).toString())
        ).trim();
  const owner =
    role === 'returnTo'
      ? people.returnToOf(rowId, text)
      : people.ownerOf(rowId, text);

  const writeText = useCallback(
    (id: string, name: string) => {
      const current = store.getBlock(databaseId)?.model as
        | DatabaseBlockModel
        | undefined;
      if (!current) return;
      if (role === 'returnTo') {
        writePersonCell(current, id, columnId, name);
        return;
      }
      const target = (
        current.props.columns as { id: string; type: string }[]
      ).find(c => c.id === columnId);
      if (!target || target.type !== 'rich-text') return;
      updateCell(current, id, { columnId, value: new Text(name) });
    },
    [columnId, databaseId, role, store]
  );

  const send = useCallback(
    (target: Target) => {
      if (readonly) return;
      if (role === 'returnTo') people.setReturnTo(rowId, target, writeText);
      else people.assign(rowId, target, writeText);
    },
    [people, readonly, role, rowId, writeText]
  );

  const label = owner ? (
    <span className={styles.topPerson}>
      <OwnerAvatar owner={owner} iconClassName={styles.propIcon} />
      {ownerName(owner)}
    </span>
  ) : (
    <span className={styles.topEmpty}>
      {role === 'returnTo' ? 'Ninguém' : 'Sem responsável'}
    </span>
  );

  if (readonly) return <PropertyValue readonly>{label}</PropertyValue>;
  return (
    <Menu
      contentOptions={{ align: 'start' }}
      items={
        <PeopleMenuItems
          team={people.team}
          managers={people.managers}
          // EclipSes: anyone can pick themselves as "Voltar para"
          meOption={role === 'returnTo' ? !people.myEmployee : people.meOption}
          owner={owner}
          mine={people.isMine(owner)}
          onSelect={send}
          clearLabel={role === 'returnTo' ? 'Tirar "Voltar para"' : undefined}
        />
      }
    >
      <PropertyValue>{label}</PropertyValue>
    </Menu>
  );
};
