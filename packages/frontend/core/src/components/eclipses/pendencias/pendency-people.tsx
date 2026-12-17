// EclipSes: who can handle a pendência (the brand's employees, the viewer and
// the workspace owners/admins) and "Enviar para": the assignment in
// `pendencyAssignments` (id `${docId}:${rowId}`) plus the name in the row's
// "Responsável" cell. Shared by the board (pendencias-panel.tsx), the
// "Nova pendência" dialog and the top of a ticket page (pendency-top.tsx).
// EclipSes: "Voltar para" is picked from the same people and stored in the
// same record (`returnToEmployeeId` / `returnToUserId`), with the name in the
// row's "Voltar para" cell; older rows (only a name) resolve by name.
import { MenuItem, MenuSeparator } from '@affine/component';
import { AuthService } from '@affine/core/modules/cloud';
import {
  type Employee,
  type PendencyAssignment,
  WorkspaceDBService,
} from '@affine/core/modules/db';
import { AccountIcon, CloseIcon, MemberIcon } from '@blocksuite/icons/rc';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import { useCallback, useMemo } from 'react';

import { AiBadge, useWorkspaceMembers } from '../employees/employees-shared';
import { useEmployees, useViewer } from '../employees/use-employees';
import { useWorkFolder } from '../employees/work-folder';
import * as styles from './pendencias-panel.css';
import { sameName } from './use-pendencias';

const CLEAR = null as unknown as string;

export type Owner =
  | { kind: 'employee'; employee: Employee }
  | { kind: 'user'; userId: string; name: string; avatar?: string | null }
  | { kind: 'text'; name: string };

/** an owner or admin of the workspace: anyone can send them a pendência */
export type Manager = { id: string; name: string; avatar?: string | null };

export type Target =
  | { employee: Employee }
  | { user: Manager }
  | { me: true }
  | null;

export const ownerName = (owner: Owner) =>
  owner.kind === 'employee' ? owner.employee.name : owner.name;

export const PersonAvatar = ({ employee }: { employee: Employee }) =>
  employee.photo ? (
    <img className={styles.avatar} src={employee.photo} alt="" />
  ) : (
    <span className={styles.avatar}>
      {employee.name.trim().charAt(0).toUpperCase()}
    </span>
  );

/** EclipSes: photo of any owner (employee photo, member avatar or initial) */
export const OwnerAvatar = ({
  owner,
  iconClassName,
}: {
  owner: Owner;
  iconClassName?: string;
}) => {
  if (owner.kind === 'employee') {
    return <PersonAvatar employee={owner.employee} />;
  }
  if (owner.kind === 'user') {
    return owner.avatar ? (
      <img className={styles.avatar} src={owner.avatar} alt="" />
    ) : (
      <span className={styles.avatar}>
        {owner.name.trim().charAt(0).toUpperCase() || '?'}
      </span>
    );
  }
  return <MemberIcon className={iconClassName} />;
};

export const usePendencyAssignments = (docId: string) => {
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

/**
 * People of the pendências page `docId` (its brand comes from the sidebar
 * folder) and the "Enviar para" action. `writeText(rowId, name)` writes the
 * "Responsável" cell (the caller knows the database).
 */
export const usePendencyPeople = (docId: string) => {
  const { employees } = useEmployees();
  const { userId, isManager } = useViewer();
  const account = useLiveData(useService(AuthService).session.account$);
  const dbService = useService(WorkspaceDBService);
  const assignments = usePendencyAssignments(docId);
  const { members } = useWorkspaceMembers();

  // EclipSes: the brand is the page's work folder (live: follows a move)
  const { brand } = useWorkFolder(docId);
  const team = useMemo(
    () => (brand ? employees.filter(e => e.brand === brand) : []),
    [brand, employees]
  );
  const myEmployee = useMemo(
    () => (userId ? team.find(e => e.userId === userId) : undefined),
    [team, userId]
  );
  const myName = myEmployee?.name || account?.label || 'Eu';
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

  /** EclipSes: an account (owner/admin or the viewer) as an owner */
  const userOwner = useCallback(
    (id: string, fallbackName: string): Owner => {
      const member = members.find(m => m.id === id);
      const isViewer = !!userId && id === userId;
      return {
        kind: 'user',
        userId: id,
        name:
          fallbackName ||
          member?.name ||
          member?.email ||
          (isViewer ? myName : '') ||
          'Gerência',
        avatar: member?.avatarUrl ?? (isViewer ? account?.avatar : null),
      };
    },
    [account?.avatar, members, myName, userId]
  );

  /** EclipSes: a person from a name only (older rows): employee, admin, text */
  const ownerByName = useCallback(
    (name: string): Owner | null => {
      if (!name) return null;
      const byName = team.find(e => sameName(e.name, name));
      if (byName) return { kind: 'employee', employee: byName };
      const manager = managers.find(m => sameName(m.name, name));
      if (manager) {
        return {
          kind: 'user',
          userId: manager.id,
          name: manager.name,
          avatar: manager.avatar,
        };
      }
      return { kind: 'text', name };
    },
    [managers, team]
  );

  const ownerOf = useCallback(
    (rowId: string, responsibleText: string): Owner | null => {
      const assigned = assignments.get(rowId);
      if (assigned?.employeeId) {
        const employee = employees.find(e => e.id === assigned.employeeId);
        if (employee) return { kind: 'employee', employee };
      }
      if (assigned?.userId) return userOwner(assigned.userId, responsibleText);
      if (!responsibleText) return null;
      const byName = team.find(e => sameName(e.name, responsibleText));
      if (byName) return { kind: 'employee', employee: byName };
      return { kind: 'text', name: responsibleText };
    },
    [assignments, employees, team, userOwner]
  );

  /** EclipSes: "Voltar para" of a row (the stored person, else by name) */
  const returnToOf = useCallback(
    (rowId: string, returnToText: string): Owner | null => {
      const assigned = assignments.get(rowId);
      if (assigned?.returnToEmployeeId) {
        const employee = employees.find(
          e => e.id === assigned.returnToEmployeeId
        );
        if (employee) return { kind: 'employee', employee };
      }
      if (assigned?.returnToUserId) {
        return userOwner(assigned.returnToUserId, returnToText);
      }
      return ownerByName(returnToText);
    },
    [assignments, employees, ownerByName, userOwner]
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

  /** name a target gets in the "Responsável" cell */
  const targetName = useCallback(
    (target: Target) => {
      if (!target) return '';
      if ('user' in target) return target.user.name;
      if ('employee' in target) return target.employee.name;
      return myName;
    },
    [myName]
  );

  const assign = useCallback(
    (
      rowId: string,
      target: Target,
      writeText: (rowId: string, name: string) => void
    ) => {
      const table = dbService.db.pendencyAssignments;
      const id = `${docId}:${rowId}`;
      if (!target) {
        const current = table.get(id);
        // EclipSes: the record also keeps "Voltar para"
        if (current?.returnToEmployeeId || current?.returnToUserId) {
          table.update(id, {
            employeeId: CLEAR,
            userId: CLEAR,
            assignedAt: CLEAR as unknown as number,
            assignedBy: CLEAR,
          });
        } else if (current) {
          table.delete(id);
        }
        writeText(rowId, '');
        return;
      }
      if ('user' in target) {
        const patch = {
          docId,
          rowId,
          employeeId: CLEAR,
          userId: target.user.id,
          assignedAt: Date.now(),
          assignedBy: userId ?? CLEAR,
        };
        if (table.get(id)) table.update(id, patch);
        else table.create({ id, ...patch });
        writeText(rowId, target.user.name);
        return;
      }
      const employee = 'employee' in target ? target.employee : myEmployee;
      const patch = {
        docId,
        rowId,
        employeeId: employee?.id ?? CLEAR,
        userId: (employee ? employee.userId : userId) ?? CLEAR,
        assignedAt: Date.now(),
        assignedBy: userId ?? CLEAR,
      };
      if (table.get(id)) table.update(id, patch);
      else table.create({ id, ...patch });
      writeText(rowId, employee ? employee.name : myName);
    },
    [dbService, docId, myEmployee, myName, userId]
  );

  /**
   * EclipSes: sets (or clears) "Voltar para" of a row; `writeName(rowId,
   * name)` writes the name in the row's "Voltar para" cell.
   */
  const setReturnTo = useCallback(
    (
      rowId: string,
      target: Target,
      writeName: (rowId: string, name: string) => void
    ) => {
      const table = dbService.db.pendencyAssignments;
      const id = `${docId}:${rowId}`;
      const current = table.get(id);
      if (!target) {
        if (current) {
          if (current.employeeId || current.userId) {
            table.update(id, {
              returnToEmployeeId: CLEAR,
              returnToUserId: CLEAR,
            });
          } else {
            table.delete(id);
          }
        }
        writeName(rowId, '');
        return;
      }
      let patch: { returnToEmployeeId: string; returnToUserId: string };
      let name: string;
      if ('user' in target) {
        patch = { returnToEmployeeId: CLEAR, returnToUserId: target.user.id };
        name = target.user.name;
      } else {
        const employee = 'employee' in target ? target.employee : myEmployee;
        patch = {
          returnToEmployeeId: employee?.id ?? CLEAR,
          returnToUserId: (employee ? employee.userId : userId) ?? CLEAR,
        };
        name = employee ? employee.name : myName;
      }
      if (current) table.update(id, patch);
      else table.create({ id, docId, rowId, ...patch });
      writeName(rowId, name);
    },
    [dbService, docId, myEmployee, myName, userId]
  );

  return {
    employees,
    userId,
    isManager,
    account,
    team,
    myEmployee,
    myName,
    managers,
    assignments,
    /** a manager who is not an employee of the brand picks "Eu" */
    meOption: isManager && !myEmployee,
    ownerOf,
    returnToOf,
    isMine,
    targetName,
    assign,
    setReturnTo,
  };
};

/** EclipSes: the owner a picked target stands for (to mark it selected) */
export const targetOwner = (
  target: Target,
  people: { myEmployee?: Employee; myName: string; userId: string | null }
): Owner | null => {
  if (!target) return null;
  if ('employee' in target) {
    return { kind: 'employee', employee: target.employee };
  }
  if ('user' in target) {
    return {
      kind: 'user',
      userId: target.user.id,
      name: target.user.name,
      avatar: target.user.avatar,
    };
  }
  if (people.myEmployee) {
    return { kind: 'employee', employee: people.myEmployee };
  }
  return people.userId
    ? { kind: 'user', userId: people.userId, name: people.myName }
    : { kind: 'text', name: people.myName };
};

/** the "Enviar para" list: Eu, the brand's employees, owners/admins */
export const PeopleMenuItems = ({
  team,
  managers,
  meOption,
  owner,
  mine,
  onSelect,
  clearLabel,
}: {
  team: Employee[];
  managers: Manager[];
  meOption: boolean;
  owner: Owner | null;
  mine: boolean;
  onSelect: (target: Target) => void;
  /** EclipSes: an item that clears the choice (e.g. "Voltar para") */
  clearLabel?: string;
}) => (
  <>
    {meOption ? (
      <MenuItem
        prefixIcon={<AccountIcon />}
        selected={mine}
        onSelect={() => onSelect({ me: true })}
      >
        Eu
      </MenuItem>
    ) : null}
    {team.map(employee => (
      <MenuItem
        key={employee.id}
        prefixIcon={<PersonAvatar employee={employee} />}
        selected={
          owner?.kind === 'employee' && owner.employee.id === employee.id
        }
        onSelect={() => onSelect({ employee })}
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
        onSelect={() => onSelect({ user: manager })}
      >
        {manager.name}
      </MenuItem>
    ))}
    {!meOption && !team.length && !managers.length ? (
      <MenuItem disabled>Nenhum funcionário nesta marca</MenuItem>
    ) : null}
    {clearLabel && owner ? (
      <>
        <MenuSeparator />
        <MenuItem prefixIcon={<CloseIcon />} onSelect={() => onSelect(null)}>
          {clearLabel}
        </MenuItem>
      </>
    ) : null}
  </>
);
