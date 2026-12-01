// EclipSes: panel of a "Pendências" page — tabs (mine, each employee of the
// brand, unclaimed) with a board grouped by Status, built from the page's own
// database. Who handles each row lives in `pendencyAssignments`; the name is
// also written to the row's "Responsável" cell. AI employees are listed like
// the others (with an "IA" tag). Every new pendência gets its own ticket page
// (kind 'pendencia'), linked through the row title.
import {
  Button,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  MenuSub,
  useConfirmModal,
} from '@affine/component';
import { AuthService } from '@affine/core/modules/cloud';
import { DocsService } from '@affine/core/modules/doc';
import {
  type Employee,
  type PendencyAssignment,
  WorkspaceDBService,
} from '@affine/core/modules/db';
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
  MemberIcon,
  MoreHorizontalIcon,
  PlusIcon,
  ProgressIcon,
  SendIcon,
  TagIcon,
  UserIcon,
} from '@blocksuite/icons/rc';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import clsx from 'clsx';
import {
  type DragEvent,
  type MouseEvent,
  memo,
  type ReactNode,
  useCallback,
  useMemo,
  useState,
} from 'react';

import { useSidebarPlace } from '../employees/employees-panel';
import { AiBadge, useWorkspaceMembers } from '../employees/employees-shared';
import { useEmployees, useViewer } from '../employees/use-employees';
import { PendenciaDialog } from './pendencia-dialog';
import * as styles from './pendencias-panel.css';
import {
  isResolved,
  openRowDetail,
  type PendencyBoard,
  type PendencyRow,
  sameName,
  type SelectOption,
  usePendencyBoard,
} from './use-pendencias';

const CLEAR = null as unknown as string;
const NO_STATUS = '__none__';

type Owner =
  | { kind: 'employee'; employee: Employee }
  | { kind: 'user'; userId: string; name: string }
  | { kind: 'text'; name: string };

/** an owner or admin of the workspace: anyone can send them a pendência */
type Manager = { id: string; name: string; avatar?: string | null };

type Target = { employee: Employee } | { user: Manager } | { me: true } | null;

const ownerName = (owner: Owner) =>
  owner.kind === 'employee' ? owner.employee.name : owner.name;

const Avatar = ({ employee }: { employee: Employee }) =>
  employee.photo ? (
    <img className={styles.avatar} src={employee.photo} alt="" />
  ) : (
    <span className={styles.avatar}>
      {employee.name.trim().charAt(0).toUpperCase()}
    </span>
  );

const Tag = ({ option, icon }: { option?: SelectOption; icon?: ReactNode }) =>
  option ? (
    <span className={styles.tag} style={{ background: option.color }}>
      {icon ? <span className={styles.tagIcon}>{icon}</span> : null}
      {option.value}
    </span>
  ) : null;

const useAssignments = (docId: string) => {
  const dbService = useService(WorkspaceDBService);
  const rows = useLiveData(
    useMemo(
      () =>
        LiveData.from(
          dbService.db.pendencyAssignments.find$() as Parameters<
            typeof LiveData.from
          >[0],
          [] as PendencyAssignment[]
        ),
      [dbService]
    )
  ) as PendencyAssignment[] | null;
  return useMemo(() => {
    const map = new Map<string, PendencyAssignment>();
    for (const row of rows ?? []) {
      if (row && row.docId === docId) map.set(row.rowId, row);
    }
    return map;
  }, [rows, docId]);
};

/** EclipSes: a row linked to its ticket page shows the page title */
const RowTitle = ({ title, docId }: { title: string; docId?: string }) => {
  const docs = useService(DocsService);
  const doc = useLiveData(docId ? docs.list.doc$(docId) : null);
  const docTitle = useLiveData(doc ? doc.title$ : null);
  const text = (docTitle || title).trim();
  return <>{text || 'Sem título'}</>;
};

export const PendenciasPanel = ({
  docId,
  doc,
}: {
  docId: string;
  doc?: Store | null;
}) => {
  const { board, setStatus, setResponsibleText, createRow, deleteRow } =
    usePendencyBoard(doc);
  const docsService = useService(DocsService);
  const { openConfirmModal } = useConfirmModal();
  const [creating, setCreating] = useState(false);
  const { employees } = useEmployees();
  const { userId, isManager } = useViewer();
  const account = useLiveData(useService(AuthService).session.account$);
  const dbService = useService(WorkspaceDBService);
  const peekView = useService(PeekViewService).peekView;
  const sidebarPlace = useSidebarPlace();
  const assignments = useAssignments(docId);
  const readonly = !doc || doc.readonly;

  const brand = useMemo(
    () => sidebarPlace(docId).brand,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sidebarPlace, docId, employees.length]
  );
  const team = useMemo(
    () => (brand ? employees.filter(e => e.brand === brand) : []),
    [brand, employees]
  );
  const myEmployee = useMemo(
    () => (userId ? team.find(e => e.userId === userId) : undefined),
    [team, userId]
  );
  const myName = myEmployee?.name || account?.label || 'Eu';
  const { members } = useWorkspaceMembers();
  // owners and admins who are not an employee of this brand (the viewer goes
  // through "Eu")
  const managers = useMemo<Manager[]>(
    () =>
      members
        .filter(
          m =>
            /^(owner|admin)$/i.test(String(m.permission ?? m.role ?? '')) &&
            m.id !== userId &&
            !team.some(e => e.userId === m.id)
        )
        .map(m => ({
          id: m.id,
          name: m.name || m.email || 'Gerência',
          avatar: m.avatarUrl,
        })),
    [members, team, userId]
  );

  const ownerOf = useCallback(
    (row: PendencyRow): Owner | null => {
      const assigned = assignments.get(row.id);
      if (assigned?.employeeId) {
        const employee = employees.find(e => e.id === assigned.employeeId);
        if (employee) return { kind: 'employee', employee };
      }
      if (assigned?.userId) {
        return {
          kind: 'user',
          userId: assigned.userId,
          name: row.responsibleText || 'Gerência',
        };
      }
      if (!row.responsibleText) return null;
      const byName = team.find(e => sameName(e.name, row.responsibleText));
      if (byName) return { kind: 'employee', employee: byName };
      return { kind: 'text', name: row.responsibleText };
    },
    [assignments, employees, team]
  );

  const isMine = useCallback(
    (owner: Owner | null) => {
      if (!owner || !userId) return false;
      if (owner.kind === 'employee') return owner.employee.userId === userId;
      if (owner.kind === 'user') return owner.userId === userId;
      return sameName(owner.name, account?.label);
    },
    [account?.label, userId]
  );

  const rows = useMemo(
    () =>
      (board?.rows ?? []).map(row => ({
        row,
        owner: ownerOf(row),
        sentByMe: !!userId && assignments.get(row.id)?.assignedBy === userId,
        resolved: isResolved(
          board?.statusOptions.find(o => o.id === row.statusId)
        ),
      })),
    [assignments, board, ownerOf, userId]
  );

  type TabKey = string;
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
        icon: account?.avatar ? (
          <img className={styles.avatar} src={account.avatar} alt="" />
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
    if (isManager) {
      const shown = new Set(list.flatMap(t => t.items.map(r => r.row.id)));
      const others = rows.filter(r => r.owner && !shown.has(r.row.id));
      if (others.length) {
        list.push({
          key: 'others',
          label: 'Outros responsáveis',
          icon: <MemberIcon className={styles.tabIcon} />,
          items: others,
          count: 0,
          showOwner: true,
        });
      }
    }
    for (const t of list) t.count = open(t.items);
    return list;
  }, [account?.avatar, isManager, isMine, rows, team, userId]);

  const [tabKey, setTabKey] = useState<TabKey>('mine');
  const current = tabs.find(t => t.key === tabKey) ?? tabs[0];

  const assign = useCallback(
    (row: PendencyRow, target: Target) => {
      if (readonly) return;
      const table = dbService.db.pendencyAssignments;
      const id = `${docId}:${row.id}`;
      if (!target) {
        if (table.get(id)) table.delete(id);
        setResponsibleText(row.id, '');
        return;
      }
      if ('user' in target) {
        const patch = {
          docId,
          rowId: row.id,
          employeeId: CLEAR,
          userId: target.user.id,
          assignedAt: Date.now(),
          assignedBy: userId ?? CLEAR,
        };
        if (table.get(id)) table.update(id, patch);
        else table.create({ id, ...patch });
        setResponsibleText(row.id, target.user.name);
        return;
      }
      const employee = 'employee' in target ? target.employee : myEmployee;
      const patch = {
        docId,
        rowId: row.id,
        employeeId: employee?.id ?? CLEAR,
        userId: (employee ? employee.userId : userId) ?? CLEAR,
        assignedAt: Date.now(),
        assignedBy: userId ?? CLEAR,
      };
      if (table.get(id)) table.update(id, patch);
      else table.create({ id, ...patch });
      setResponsibleText(row.id, employee ? employee.name : myName);
    },
    [dbService, docId, myEmployee, myName, readonly, setResponsibleText, userId]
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

  /** a new page for a pendência, marked as its ticket page */
  const createTicketPage = useCallback(
    (title: string) => {
      const record = docsService.createDoc({
        title: title.trim(),
        primaryMode: 'page',
      });
      const props = dbService.db.docProperties;
      if (props.get(record.id)) {
        props.update(record.id, { eclipsesKind: 'pendencia' });
      } else {
        props.create({ id: record.id, eclipsesKind: 'pendencia' });
      }
      return record.id;
    },
    [dbService, docsService]
  );

  const newAssignee = useMemo((): {
    name: string;
    target: Target;
  } | null => {
    if (current.key === 'mine') return { name: 'você', target: { me: true } };
    if (current.employee) {
      return {
        name: current.employee.name,
        target: { employee: current.employee },
      };
    }
    return null;
  }, [current]);

  if (!board) {
    return (
      <div className={styles.container}>
        <div className={styles.root} data-eclipses-pendencias-panel>
          <div className={styles.empty}>
            Esta página ainda não tem uma base com a coluna Status.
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
                {t.employee ? <Avatar employee={t.employee} /> : t.icon}
                {t.label}
                {t.employee?.ai ? <AiBadge /> : null}
                {t.count ? (
                  <span className={styles.tabCount}>{t.count}</span>
                ) : null}
              </button>
            ))}
          </div>
          {readonly ? null : (
            <Button
              variant="primary"
              className={styles.newButton}
              prefix={<PlusIcon />}
              onClick={() => setCreating(true)}
            >
              Nova pendência
            </Button>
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
          meOption={isManager && !myEmployee}
          isMine={isMine}
          onOpen={open}
          onAssign={assign}
          onStatus={setStatus}
          onDelete={remove}
        />

        <PendenciaDialog
          open={creating}
          board={board}
          assignee={newAssignee?.name}
          onClose={() => setCreating(false)}
          onCreate={draft => {
            setCreating(false);
            // every new pendência gets its own ticket page
            const pageId = createTicketPage(draft.title);
            const rowId = createRow({ ...draft, docRefId: pageId });
            if (!rowId) {
              docsService.list.doc$(pageId).value?.moveToTrash();
              return;
            }
            const row = { id: rowId, docRefId: pageId } as PendencyRow;
            if (newAssignee) assign(row, newAssignee.target);
            open(row);
          }}
        />
      </div>
    </div>
  );
};

type Item = {
  row: PendencyRow;
  owner: Owner | null;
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
    <>
      {meOption ? (
        <MenuItem
          prefixIcon={<AccountIcon />}
          selected={mine}
          onSelect={() => onAssign(row, { me: true })}
        >
          Eu
        </MenuItem>
      ) : null}
      {team.map(employee => (
        <MenuItem
          key={employee.id}
          prefixIcon={<Avatar employee={employee} />}
          selected={
            owner?.kind === 'employee' && owner.employee.id === employee.id
          }
          onSelect={() => onAssign(row, { employee })}
        >
          {employee.name}
          {employee.ai ? (
            <>
              {' '}
              <AiBadge />
            </>
          ) : null}
        </MenuItem>
      ))}
      {managers.length && (meOption || team.length) ? <MenuSeparator /> : null}
      {managers.map(manager => (
        <MenuItem
          key={manager.id}
          prefixIcon={
            manager.avatar ? (
              <img className={styles.avatar} src={manager.avatar} alt="" />
            ) : (
              <span className={styles.avatar}>
                {manager.name.trim().charAt(0).toUpperCase()}
              </span>
            )
          }
          selected={owner?.kind === 'user' && owner.userId === manager.id}
          onSelect={() => onAssign(row, { user: manager })}
        >
          {manager.name}
        </MenuItem>
      ))}
      {!meOption && !team.length && !managers.length ? (
        <MenuItem disabled>Nenhum funcionário nesta marca</MenuItem>
      ) : null}
    </>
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
            {owner.kind === 'employee' ? (
              <Avatar employee={owner.employee} />
            ) : (
              <MemberIcon className={styles.propIcon} />
            )}
            <span className={styles.propText}>{ownerName(owner)}</span>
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
