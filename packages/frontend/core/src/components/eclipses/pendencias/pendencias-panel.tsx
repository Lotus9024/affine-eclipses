// EclipSes: panel of a "Pendências" page — tabs (mine, each employee of the
// brand, unclaimed, sent) with a board grouped by Status, built from the page's
// own database. Who handles each row lives in `pendencyAssignments`; the name
// is also written to the row's "Responsável" cell (pendency-people.tsx). AI
// employees are listed like the others (with an "IA" tag). Every new pendência
// gets its own ticket page (kind 'pendencia'), linked through the row title;
// its description is written as the page content. The fields (top of a ticket
// page, asked on create, required, order) are configured with the gear button
// (pendency-config-dialog.tsx); the chosen tab survives remounts. A card
// shows its "Voltar para" person (pendencyAssignments.returnTo*) as a small
// avatar. The header shows the page's work folder (WorkFolderPicker).
import {
  Button,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  MenuSub,
  useConfirmModal,
} from '@affine/component';
import { type Employee, WorkspaceDBService } from '@affine/core/modules/db';
import { DocsService } from '@affine/core/modules/doc';
import { PeekViewService } from '@affine/core/modules/peek-view';
import type { Store } from '@blocksuite/affine/store';
import {
  AccountIcon,
  CenterPeekIcon,
  CloseIcon,
  DeleteIcon,
  FlashPanelIcon,
  HandIcon,
  InboxIcon,
  MoreHorizontalIcon,
  PlusIcon,
  ProgressIcon,
  SendIcon,
  SettingsIcon,
  TagIcon,
  UndoIcon,
  UserIcon,
} from '@blocksuite/icons/rc';
import { useLiveData, useService } from '@toeverything/infra';
import clsx from 'clsx';
import {
  type DragEvent,
  memo,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useMemo,
  useState,
} from 'react';

import { AiBadge } from '../employees/employees-shared';
import { WorkFolderPicker } from '../employees/work-folder';
import { applyChildIcon } from '../sidebar-config/child-icon';
import { PendenciaDialog } from './pendencia-dialog';
import * as styles from './pendencias-panel.css';
import { resolveFields, usePendencyConfig } from './pendency-config';
import { PendencyConfigDialog } from './pendency-config-dialog';
import { writeMarkdownBlocks } from './pendency-markdown';
import {
  type Manager,
  type Owner,
  OwnerAvatar,
  ownerName,
  PeopleMenuItems,
  PersonAvatar,
  type Target,
  usePendencyPeople,
} from './pendency-people';
import {
  createPendencyBase,
  isResolved,
  openRowDetail,
  type PendencyBoard,
  type PendencyRow,
  type SelectOption,
  usePendencyBoard,
} from './use-pendencias';

const NO_STATUS = '__none__';

const Tag = ({ option, icon }: { option?: SelectOption; icon?: ReactNode }) =>
  option ? (
    <span className={styles.tag} style={{ background: option.color }}>
      {icon ? <span className={styles.tagIcon}>{icon}</span> : null}
      {option.value}
    </span>
  ) : null;

/** EclipSes: the chosen tab of each pendências page survives remounts */
const tabStorageKey = (docId: string) => `eclipses:pendencias-tab:${docId}`;
const readTab = (docId: string) => {
  try {
    return sessionStorage.getItem(tabStorageKey(docId)) || 'mine';
  } catch {
    return 'mine';
  }
};
const usePersistedTab = (docId: string) => {
  const [state, setState] = useState(() => ({ docId, key: readTab(docId) }));
  // another page in the same panel instance reads its own tab
  const key = state.docId === docId ? state.key : readTab(docId);
  const setKey = useCallback(
    (next: string) => {
      setState({ docId, key: next });
      try {
        sessionStorage.setItem(tabStorageKey(docId), next);
      } catch {
        // private mode: the tab just does not persist
      }
    },
    [docId]
  );
  return [key, setKey] as const;
};

/** EclipSes: a row linked to its ticket page shows the page title */
const RowTitle = ({ title, docId }: { title: string; docId?: string }) => {
  const docs = useService(DocsService);
  const doc = useLiveData(docId ? docs.list.doc$(docId) : null);
  const docTitle = useLiveData(doc ? doc.title$ : null);
  const text = (docTitle || title).trim();
  return text || 'Sem título';
};

export const PendenciasPanel = ({
  docId,
  doc,
}: {
  docId: string;
  doc?: Store | null;
}) => {
  const {
    board,
    setStatus,
    setResponsibleText,
    setReturnToText,
    createRow,
    deleteRow,
    addColumn,
    setColumnOptions,
  } = usePendencyBoard(doc);
  const docsService = useService(DocsService);
  const { openConfirmModal } = useConfirmModal();
  const [creating, setCreating] = useState(false);
  const [configuring, setConfiguring] = useState(false);
  const dbService = useService(WorkspaceDBService);
  const peekView = useService(PeekViewService).peekView;
  const people = usePendencyPeople(docId);
  const {
    userId,
    isManager,
    account,
    team,
    managers,
    assignments,
    meOption,
    ownerOf,
    returnToOf,
    isMine,
  } = people;
  const { config, save: saveConfig } = usePendencyConfig(docId);
  const fields = useMemo(
    () => (board ? resolveFields(board.columns, config) : []),
    [board, config]
  );
  const readonly = !doc || doc.readonly;

  const rows = useMemo(
    () =>
      (board?.rows ?? []).map(row => ({
        row,
        owner: ownerOf(row.id, row.responsibleText),
        returnTo: returnToOf(row.id, row.returnToText),
        sentByMe: !!userId && assignments.get(row.id)?.assignedBy === userId,
        resolved: isResolved(
          board?.statusOptions.find(o => o.id === row.statusId)
        ),
      })),
    [assignments, board, ownerOf, returnToOf, userId]
  );

  type TabKey = string;
  const accountAvatar = account?.avatar;
  const tabs = useMemo(() => {
    const open = (list: typeof rows) => list.filter(r => !r.resolved).length;
    const mine = rows.filter(r => isMine(r.owner));
    const free = rows.filter(r => !r.owner && !r.resolved);
    const list: {
      key: TabKey;
      label: string;
      employee?: Employee;
      icon?: ReactNode;
      items: typeof rows;
      count: number;
      hideEmpty?: boolean;
      showOwner?: boolean;
    }[] = [
      {
        key: 'mine',
        label: 'Minhas pendências',
        icon: accountAvatar ? (
          <img className={styles.avatar} src={accountAvatar} alt="" />
        ) : (
          <AccountIcon className={styles.tabIcon} />
        ),
        items: mine,
        count: 0,
      },
    ];
    if (isManager) {
      for (const employee of team) {
        if (employee.userId && employee.userId === userId) continue;
        const items = rows.filter(
          r =>
            r.owner?.kind === 'employee' && r.owner.employee.id === employee.id
        );
        list.push({
          key: `employee:${employee.id}`,
          label: employee.name,
          employee,
          items,
          count: 0,
        });
      }
    }
    list.push({
      key: 'free',
      label: 'Sem resgate',
      icon: <InboxIcon className={styles.tabIcon} />,
      items: free,
      count: 0,
      hideEmpty: true,
    });
    // what the viewer sent to someone else (e.g. an employee to the owner)
    const sent = rows.filter(r => r.sentByMe && r.owner && !isMine(r.owner));
    if (sent.length) {
      list.push({
        key: 'sent',
        label: 'Enviadas',
        icon: <SendIcon className={styles.tabIcon} />,
        items: sent,
        count: 0,
        showOwner: true,
      });
    }
    // EclipSes: no "Outros responsáveis" tab — every person is already a tab
    // or in the "Enviar para" list
    for (const t of list) t.count = open(t.items);
    return list;
  }, [accountAvatar, isManager, isMine, rows, team, userId]);

  const [tabKey, setTabKey] = usePersistedTab(docId);
  const current = tabs.find(t => t.key === tabKey) ?? tabs[0];

  const assign = useCallback(
    (row: PendencyRow, target: Target) => {
      if (readonly) return;
      people.assign(row.id, target, setResponsibleText);
    },
    [people, readonly, setResponsibleText]
  );

  const open = useCallback(
    (row: PendencyRow) => {
      if (!board) return;
      if (row.docRefId) {
        // older (imported) ticket pages get their kind when first opened, so
        // they show the comments section too
        const props = dbService.db.docProperties;
        const current = props.get(row.docRefId);
        if (!current) {
          props.create({ id: row.docRefId, eclipsesKind: 'pendencia' });
        } else if (!current.eclipsesKind) {
          props.update(row.docRefId, { eclipsesKind: 'pendencia' });
        }
        peekView
          .open({
            type: 'doc',
            docRef: {
              docId: row.docRefId,
              databaseId: board.databaseId,
              databaseDocId: docId,
              databaseRowId: row.id,
            },
          })
          .catch(console.error);
        return;
      }
      openRowDetail(board.databaseId, row.id);
    },
    [board, dbService, docId, peekView]
  );

  const remove = useCallback(
    (row: PendencyRow) => {
      if (readonly) return;
      const name =
        (row.docRefId
          ? docsService.list.doc$(row.docRefId).value?.title$.value
          : '') ||
        row.title ||
        'Sem título';
      openConfirmModal({
        title: 'Excluir pendência?',
        description: row.docRefId
          ? `"${name}" sai da lista e a página dela vai para a lixeira.`
          : `"${name}" sai da lista.`,
        confirmText: 'Excluir',
        cancelText: 'Cancelar',
        confirmButtonOptions: { variant: 'error' },
        onConfirm: () => {
          const table = dbService.db.pendencyAssignments;
          const id = `${docId}:${row.id}`;
          if (table.get(id)) table.delete(id);
          deleteRow(row.id);
          if (row.docRefId) {
            docsService.list.doc$(row.docRefId).value?.moveToTrash();
          }
        },
      });
    },
    [dbService, deleteRow, docId, docsService, openConfirmModal, readonly]
  );

  /**
   * a new page for a pendência, marked as its ticket page; the description
   * (simple markdown) becomes its content
   */
  const createTicketPage = useCallback(
    (title: string, description?: string) => {
      const record = docsService.createDoc({
        title: title.trim(),
        primaryMode: 'page',
        docProps: description?.trim()
          ? {
              onStoreLoad: (store, { noteId, paragraphId }) =>
                writeMarkdownBlocks(store, noteId, description, paragraphId),
            }
          : undefined,
      });
      const props = dbService.db.docProperties;
      if (props.get(record.id)) {
        props.update(record.id, { eclipsesKind: 'pendencia' });
      } else {
        props.create({ id: record.id, eclipsesKind: 'pendencia' });
      }
      // EclipSes: default sub-page icon of the pendências page
      applyChildIcon(dbService.db, docId, record.id);
      return record.id;
    },
    [dbService, docId, docsService]
  );

  /** who a new pendência goes to: the open tab's person, or the viewer */
  const newAssignee = useMemo((): Target => {
    if (current.employee) return { employee: current.employee };
    return { me: true };
  }, [current]);

  if (!board) {
    return (
      <div className={styles.container}>
        <div className={styles.root} data-eclipses-pendencias-panel>
          <WorkFolderPicker docId={docId} />
          <div className={styles.empty}>
            Esta página ainda não tem uma base de pendências (uma base com a
            coluna Status).
            {readonly || !doc ? null : (
              <div style={{ marginTop: 12 }}>
                <Button
                  variant="primary"
                  prefix={<PlusIcon />}
                  onClick={() => {
                    createPendencyBase(doc);
                  }}
                >
                  Criar base de pendências
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <style>{`affine-database[data-block-id="${CSS.escape(
        board.databaseId
      )}"]{display:none !important}`}</style>
      <div className={styles.root} data-eclipses-pendencias-panel>
        <WorkFolderPicker docId={docId} />
        <div className={styles.header}>
          <div className={clsx(styles.tabs, styles.headerTabs)} role="tablist">
            {tabs.map(t => (
              <button
                key={t.key}
                type="button"
                role="tab"
                className={styles.tab}
                data-active={t.key === current.key}
                onClick={() => setTabKey(t.key)}
              >
                {t.employee ? <PersonAvatar employee={t.employee} /> : t.icon}
                {t.label}
                {t.employee?.ai ? <AiBadge /> : null}
                {t.count ? (
                  <span className={styles.tabCount}>{t.count}</span>
                ) : null}
              </button>
            ))}
          </div>
          {readonly ? null : (
            <div className={styles.headerActions}>
              <IconButton
                size="20"
                tooltip="Configurar pendências"
                onClick={() => setConfiguring(true)}
              >
                <SettingsIcon />
              </IconButton>
              <Button
                variant="primary"
                prefix={<PlusIcon />}
                onClick={() => setCreating(true)}
              >
                Nova pendência
              </Button>
            </div>
          )}
        </div>

        <BoardView
          key={current.key}
          board={board}
          items={current.items}
          hideEmpty={!!current.hideEmpty}
          showOwner={!!current.showOwner}
          readonly={readonly}
          team={team}
          managers={managers}
          meOption={meOption}
          isMine={isMine}
          onOpen={open}
          onAssign={assign}
          onStatus={setStatus}
          onDelete={remove}
        />

        <PendenciaDialog
          open={creating}
          board={board}
          fields={fields}
          people={people}
          defaultAssignee={newAssignee}
          onClose={() => setCreating(false)}
          onCreate={draft => {
            setCreating(false);
            // every new pendência gets its own ticket page
            const pageId = createTicketPage(draft.title, draft.description);
            const rowId = createRow({ ...draft, docRefId: pageId });
            if (!rowId) {
              docsService.list.doc$(pageId).value?.moveToTrash();
              return;
            }
            const row = { id: rowId, docRefId: pageId } as PendencyRow;
            assign(row, draft.assignee);
            if (draft.returnTo) {
              people.setReturnTo(rowId, draft.returnTo, setReturnToText);
            }
            open(row);
          }}
        />

        {configuring ? (
          <PendencyConfigDialog
            open={configuring}
            board={board}
            fields={fields}
            saved={!!config}
            onClose={() => setConfiguring(false)}
            onSave={(next, columnOps) => {
              // new columns first: the configuration refers to their ids
              const ids = new Map<string, string>();
              for (const add of columnOps.added) {
                const id = addColumn(add.type, add.name);
                if (!id) continue;
                ids.set(add.tempId, id);
                if (add.options?.length) setColumnOptions(id, add.options);
              }
              for (const [columnId, options] of columnOps.options) {
                setColumnOptions(columnId, options);
              }
              saveConfig({
                version: 1,
                fields: next.fields
                  .map(f => ({ ...f, id: ids.get(f.id) ?? f.id }))
                  .filter(f => !f.id.startsWith('new:')),
              });
              setConfiguring(false);
            }}
          />
        ) : null}
      </div>
    </div>
  );
};

type Item = {
  row: PendencyRow;
  owner: Owner | null;
  /** EclipSes: "Voltar para" */
  returnTo: Owner | null;
  resolved: boolean;
  sentByMe?: boolean;
};

const BoardView = ({
  board,
  items,
  hideEmpty,
  showOwner,
  readonly,
  team,
  managers,
  meOption,
  isMine,
  onOpen,
  onAssign,
  onStatus,
  onDelete,
}: {
  board: PendencyBoard;
  items: Item[];
  hideEmpty: boolean;
  showOwner: boolean;
  readonly: boolean;
  team: Employee[];
  managers: Manager[];
  meOption: boolean;
  isMine: (owner: Owner | null) => boolean;
  onOpen: (row: PendencyRow) => void;
  onAssign: (row: PendencyRow, target: Target) => void;
  onStatus: (rowId: string, optionId: string) => void;
  onDelete: (row: PendencyRow) => void;
}) => {
  const [over, setOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const groups = useMemo(() => {
    const urgency = new Map(board.urgencyOptions.map((o, i) => [o.id, i]));
    const rank = (item: Item) =>
      item.row.urgencyId !== undefined
        ? (urgency.get(item.row.urgencyId) ?? 999)
        : 999;
    const sorted = [...items].sort(
      (a, b) => rank(a) - rank(b) || a.row.index - b.row.index
    );
    const known = new Set(board.statusOptions.map(o => o.id));
    const list = board.statusOptions.map(option => ({
      id: option.id,
      option: option as SelectOption | undefined,
      items: sorted.filter(i => i.row.statusId === option.id),
    }));
    const loose = sorted.filter(
      i => !i.row.statusId || !known.has(i.row.statusId)
    );
    if (loose.length) {
      list.unshift({ id: NO_STATUS, option: undefined, items: loose });
    }
    return hideEmpty ? list.filter(g => g.items.length) : list;
  }, [board, hideEmpty, items]);

  const drop = (event: DragEvent, groupId: string) => {
    event.preventDefault();
    setOver(null);
    const rowId = event.dataTransfer.getData('text/x-eclipses-pendency');
    if (!rowId || groupId === NO_STATUS || readonly) return;
    onStatus(rowId, groupId);
  };

  if (!groups.length) {
    return <div className={styles.empty}>Nenhuma pendência aqui.</div>;
  }

  return (
    <div className={styles.board}>
      {groups.map(group => (
        <div
          key={group.id}
          className={styles.group}
          data-over={over === group.id}
          onDragOver={event => {
            if (!dragging || group.id === NO_STATUS) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            if (over !== group.id) setOver(group.id);
          }}
          onDragLeave={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node)) {
              setOver(o => (o === group.id ? null : o));
            }
          }}
          onDrop={event => drop(event, group.id)}
        >
          <div className={styles.groupHead}>
            {group.option ? (
              <Tag option={group.option} />
            ) : (
              <span>Sem status</span>
            )}
            <span>{group.items.length}</span>
          </div>
          {group.items.length ? (
            group.items.map(item => (
              <Card
                key={item.row.id}
                item={item}
                board={board}
                showOwner={showOwner}
                readonly={readonly}
                team={team}
                managers={managers}
                meOption={meOption}
                mine={isMine(item.owner)}
                dragging={dragging === item.row.id}
                onDragState={setDragging}
                onOpen={onOpen}
                onAssign={onAssign}
                onStatus={onStatus}
                onDelete={onDelete}
              />
            ))
          ) : (
            <div className={styles.groupEmpty}>Vazio</div>
          )}
        </div>
      ))}
    </div>
  );
};

const stop = (event: MouseEvent) => event.stopPropagation();

// memo: a drag over a column or a tab change must not redraw every card
const Card = memo(function Card({
  item,
  board,
  showOwner,
  readonly,
  team,
  managers,
  meOption,
  mine,
  dragging,
  onDragState,
  onOpen,
  onAssign,
  onStatus,
  onDelete,
}: {
  item: Item;
  board: PendencyBoard;
  showOwner: boolean;
  readonly: boolean;
  team: Employee[];
  managers: Manager[];
  meOption: boolean;
  mine: boolean;
  dragging: boolean;
  onDragState: (rowId: string | null) => void;
  onOpen: (row: PendencyRow) => void;
  onAssign: (row: PendencyRow, target: Target) => void;
  onStatus: (rowId: string, optionId: string) => void;
  onDelete: (row: PendencyRow) => void;
}) {
  const { row, owner } = item;
  const urgency = board.urgencyOptions.find(o => o.id === row.urgencyId);
  const type = board.typeOptions.find(o => o.id === row.typeId);
  const [menuOpen, setMenuOpen] = useState(false);

  const people = (
    <PeopleMenuItems
      team={team}
      managers={managers}
      meOption={meOption}
      owner={owner}
      mine={mine}
      onSelect={target => onAssign(row, target)}
    />
  );

  return (
    <div
      className={styles.card}
      data-dragging={dragging}
      data-active={menuOpen}
      draggable={!readonly}
      onDragStart={event => {
        event.dataTransfer.setData('text/x-eclipses-pendency', row.id);
        event.dataTransfer.effectAllowed = 'move';
        onDragState(row.id);
      }}
      onDragEnd={() => onDragState(null)}
      onClick={event => {
        // menus are rendered in portals: ignore clicks that come from them
        if (!event.currentTarget.contains(event.target as Node)) return;
        onOpen(row);
      }}
    >
      <div className={styles.title}>
        <RowTitle title={row.title} docId={row.docRefId} />
      </div>
      <div className={styles.props}>
        {urgency ? (
          <div className={styles.prop}>
            <FlashPanelIcon className={styles.propIcon} />
            <Tag option={urgency} />
          </div>
        ) : null}
        {type ? (
          <div className={styles.prop}>
            <TagIcon className={styles.propIcon} />
            <Tag option={type} />
          </div>
        ) : null}
        {row.client ? (
          <div className={styles.prop}>
            <UserIcon className={styles.propIcon} />
            <span className={styles.propText}>{row.client}</span>
          </div>
        ) : null}
        {showOwner && owner ? (
          <div className={styles.prop}>
            <OwnerAvatar owner={owner} iconClassName={styles.propIcon} />
            <span className={styles.propText}>{ownerName(owner)}</span>
          </div>
        ) : null}
        {item.returnTo ? (
          <div
            className={styles.prop}
            title={`Voltar para ${ownerName(item.returnTo)}`}
          >
            <UndoIcon className={styles.propIcon} />
            <OwnerAvatar
              owner={item.returnTo}
              iconClassName={styles.propIcon}
            />
            <span className={styles.propText}>{ownerName(item.returnTo)}</span>
          </div>
        ) : null}
      </div>
      {readonly ? null : (
        <div className={styles.ops} onClick={stop}>
          {!owner ? (
            <Button
              variant="primary"
              size="default"
              className={styles.claim}
              prefix={<HandIcon />}
              onClick={() => onAssign(row, { me: true })}
            >
              Resgatar
            </Button>
          ) : null}
          <Menu contentOptions={{ align: 'end', onClick: stop }} items={people}>
            <IconButton
              className={styles.op}
              size="16"
              tooltip="Enviar para"
              onClick={stop}
            >
              <SendIcon />
            </IconButton>
          </Menu>
          <Menu
            rootOptions={{ open: menuOpen, onOpenChange: setMenuOpen }}
            contentOptions={{ align: 'end', onClick: stop }}
            items={
              <>
                <MenuItem
                  prefixIcon={<CenterPeekIcon />}
                  onSelect={() => onOpen(row)}
                >
                  Abrir
                </MenuItem>
                <MenuSub
                  triggerOptions={{ prefixIcon: <SendIcon /> }}
                  items={people}
                >
                  Enviar para
                </MenuSub>
                <MenuSub
                  triggerOptions={{ prefixIcon: <ProgressIcon /> }}
                  items={board.statusOptions.map(option => (
                    <MenuItem
                      key={option.id}
                      selected={option.id === row.statusId}
                      onSelect={() => onStatus(row.id, option.id)}
                    >
                      <Tag option={option} />
                    </MenuItem>
                  ))}
                >
                  Status
                </MenuSub>
                {owner ? (
                  <>
                    <MenuSeparator />
                    <MenuItem
                      prefixIcon={<CloseIcon />}
                      onSelect={() => onAssign(row, null)}
                    >
                      Tirar responsável
                    </MenuItem>
                  </>
                ) : null}
                <MenuSeparator />
                <MenuItem
                  type="danger"
                  prefixIcon={<DeleteIcon />}
                  onSelect={() => onDelete(row)}
                >
                  Excluir
                </MenuItem>
              </>
            }
          >
            <IconButton
              className={styles.op}
              size="16"
              tooltip="Mais opções"
              onClick={stop}
            >
              <MoreHorizontalIcon />
            </IconButton>
          </Menu>
        </div>
      )}
    </div>
  );
});
