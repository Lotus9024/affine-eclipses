import {
  Divider,
  PropertyCollapsibleContent,
  PropertyCollapsibleSection,
  PropertyName,
} from '@affine/component';
import { AffinePageReference } from '@affine/core/components/affine/reference-link';
import {
  PendencyResponsibleValue,
  usePendencyTop,
} from '@affine/core/components/eclipses/pendencias/pendency-top';
import { DocService } from '@affine/core/modules/doc';
import { TemplateDocService } from '@affine/core/modules/template-doc';
import { useI18n } from '@affine/i18n';
import type { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import { DatabaseTableViewIcon, PageIcon } from '@blocksuite/icons/rc';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import { useMemo } from 'react';
import type { Observable } from 'rxjs';

import { DocDatabaseBacklinksService } from '../../services/doc-database-backlinks';
import type { DatabaseRow, DatabaseValueCell } from '../../types';
import { DatabaseRendererTypes } from './constant';
import * as styles from './doc-database-backlink-info.css';

type CellConfig =
  (typeof DatabaseRendererTypes)[keyof typeof DatabaseRendererTypes];

const DatabaseBacklinkCellName = ({
  cell,
  config,
  required,
}: {
  cell: DatabaseValueCell;
  config: CellConfig;
  /** EclipSes: a required field of a pendência */
  required?: boolean;
}) => {
  const propertyName = useLiveData(cell.property.name$);
  const t = useI18n();
  const name =
    propertyName ?? (config.name ? t.t(config.name) : t['unnamed']());
  return (
    <PropertyName icon={<config.Icon />} name={required ? `${name} *` : name} />
  );
};

const DatabaseBacklinkCell = ({
  cell,
  dataSource,
  rowId,
  onChange,
  required,
  pendency,
}: {
  cell: DatabaseValueCell;
  dataSource: DatabaseBlockDataSource;
  rowId: string;
  onChange: (value: unknown) => void;
  required?: boolean;
  /** EclipSes: "Responsável" / "Voltar para" of a pendência — a person picker */
  pendency?: {
    databaseDocId: string;
    databaseId: string;
    role: 'responsible' | 'returnTo';
  };
}) => {
  const cellType = useLiveData(cell.property.type$);

  const config = cellType ? DatabaseRendererTypes[cellType] : undefined;

  // do not render title cell!
  if (!config || cellType === 'title') {
    return null;
  }

  return (
    <li
      key={cell.id}
      className={styles.cell}
      data-testid="database-backlink-cell"
    >
      <DatabaseBacklinkCellName
        cell={cell}
        config={config}
        required={required}
      />
      {pendency ? (
        <PendencyResponsibleValue
          databaseDocId={pendency.databaseDocId}
          databaseId={pendency.databaseId}
          rowId={rowId}
          columnId={cell.property.id}
          store={dataSource.doc}
          value$={cell.value$}
          role={pendency.role}
        />
      ) : (
        <config.Renderer
          cell={cell}
          dataSource={dataSource}
          rowId={rowId}
          onChange={onChange}
        />
      )}
    </li>
  );
};

/**
 * A row in the database backlink info.
 * Note: it is being rendered in a list. The name might be confusing.
 */
const DatabaseBacklinkRow = ({
  defaultOpen = false,
  row$,
  onChange,
}: {
  defaultOpen?: boolean;
  row$: Observable<DatabaseRow | undefined>;
  onChange?: (
    row: DatabaseRow,
    cell: DatabaseValueCell,
    value: unknown
  ) => void;
}) => {
  const row = useLiveData(
    useMemo(() => LiveData.from(row$, undefined), [row$])
  );
  // EclipSes: a row of a "Pendências" base shows only its configured fields
  const pendencyTop = usePendencyTop(row?.docId, row?.cells);
  const sortedCells = useMemo(() => {
    const cells = row?.cells.filter(cell => cell.property.id !== 'title');
    if (cells && pendencyTop) {
      const byId = new Map(cells.map(cell => [cell.property.id, cell]));
      return pendencyTop.order
        .map(id => byId.get(id))
        .filter((cell): cell is DatabaseValueCell => !!cell);
    }
    return cells?.toSorted((a, b) => {
      return (a.property.name$.value ?? '').localeCompare(
        b.property.name$.value ?? ''
      );
    });
  }, [row?.cells, pendencyTop]);
  const t = useI18n();
  const templateDocService = useService(TemplateDocService);

  const isTemplateDoc = useLiveData(
    useMemo(
      () =>
        row?.docId ? templateDocService.list.isTemplate$(row.docId) : undefined,
      [row, templateDocService.list]
    )
  );

  const pageRefParams = useMemo(() => {
    const params = new URLSearchParams();
    if (row?.id) {
      params.set('blockIds', row.databaseId);
    }
    return params;
  }, [row]);

  if (!row || !sortedCells || sortedCells.length === 0 || isTemplateDoc) {
    return null;
  }

  return (
    <>
      <PropertyCollapsibleSection
        title={
          <span className={styles.databaseNameWrapper}>
            <span className={styles.databaseName}>
              {row.databaseName || t['unnamed']()}
            </span>
            {t['properties']()}
          </span>
        }
        defaultCollapsed={!defaultOpen}
        icon={<DatabaseTableViewIcon />}
        suffix={
          <AffinePageReference
            className={
              BUILD_CONFIG.isMobileEdition
                ? styles.mobileDocRefLink
                : styles.docRefLink
            }
            pageId={row.docId}
            params={pageRefParams}
            Icon={PageIcon}
          />
        }
      >
        <PropertyCollapsibleContent
          className={styles.cellList}
          collapsible={false}
        >
          {sortedCells.map(cell => {
            return (
              <DatabaseBacklinkCell
                key={cell.id}
                cell={cell}
                dataSource={row.dataSource}
                rowId={row.id}
                onChange={value => onChange?.(row, cell, value)}
                required={pendencyTop?.required.has(cell.property.id)}
                pendency={
                  pendencyTop?.responsibleId === cell.property.id
                    ? {
                        databaseDocId: row.docId,
                        databaseId: row.databaseId,
                        role: 'responsible',
                      }
                    : pendencyTop?.returnToId === cell.property.id
                      ? {
                          databaseDocId: row.docId,
                          databaseId: row.databaseId,
                          role: 'returnTo',
                        }
                      : undefined
                }
              />
            );
          })}
        </PropertyCollapsibleContent>
      </PropertyCollapsibleSection>
      <Divider size="thinner" className={styles.divider} />
    </>
  );
};

export const DocDatabaseBacklinkInfo = ({
  defaultOpen,
  openAll,
  onChange,
}: {
  /** EclipSes: every row section starts open (Notion-like row page) */
  openAll?: boolean;
  defaultOpen?: {
    databaseBlockId: string;
    rowId: string;
    docId: string;
  }[];
  onChange?: (
    row: DatabaseRow,
    cell: DatabaseValueCell,
    value: unknown
  ) => void;
}) => {
  const doc = useService(DocService).doc;
  const docDatabaseBacklinks = useService(DocDatabaseBacklinksService);
  const rows = useLiveData(
    useMemo(
      () =>
        LiveData.from(
          docDatabaseBacklinks.watchDbBacklinkRows$(doc.id, defaultOpen),
          []
        ),
      [docDatabaseBacklinks, doc.id, defaultOpen]
    )
  );

  if (!rows.length) {
    return null;
  }

  return (
    <div className={styles.root}>
      {rows.map(({ docId, databaseBlockId, rowId, row$ }) => (
        <DatabaseBacklinkRow
          key={`${docId}-${rowId}`}
          defaultOpen={
            !!openAll ||
            (defaultOpen?.some(
              backlink =>
                backlink.databaseBlockId === databaseBlockId &&
                backlink.rowId === rowId &&
                backlink.docId === docId
            ) ??
              false)
          }
          row$={row$}
          onChange={onChange}
        />
      ))}
    </div>
  );
};
