// EclipSes: employees — data access (workspace DB tables, synced to everyone).
import { AuthService } from '@affine/core/modules/cloud';
import {
  type DocProperties,
  type Employee,
  type EmployeeAgendaCheck,
  type EmployeeAgendaTask,
  type EmployeeTimeEntry,
  WorkspaceDBService,
} from '@affine/core/modules/db';
import { WorkspacePermissionService } from '@affine/core/modules/permissions';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import { useCallback, useMemo } from 'react';

import { checkId } from './model';

const useTable = <T>(
  pick: (db: WorkspaceDBService['db']) => { find$: () => unknown },
  deps: unknown[] = []
): T[] => {
  const dbService = useService(WorkspaceDBService);
  const rows = useLiveData(
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useMemo(
      () =>
        LiveData.from(
          pick(dbService.db).find$() as Parameters<typeof LiveData.from>[0],
          [] as T[]
        ),
      [dbService, ...deps]
    )
  ) as T[] | null;
  return rows ?? [];
};

/** Special page kind of a document ('employees' | 'employee' | undefined) */
export const usePageKind = (docId: string) => {
  const dbService = useService(WorkspaceDBService);
  const props = useLiveData(
    useMemo(
      () => LiveData.from(dbService.db.docProperties.get$(docId), null),
      [dbService, docId]
    )
  ) as DocProperties | null;
  return {
    kind: props?.eclipsesKind,
    employeeId: props?.eclipsesEmployeeId,
  };
};

export const useSetPageKind = () => {
  const dbService = useService(WorkspaceDBService);
  return useCallback(
    (docId: string, kind: string | null, employeeId?: string) => {
      const patch = {
        eclipsesKind: (kind ?? null) as unknown as string,
        eclipsesEmployeeId: (employeeId ?? null) as unknown as string,
      };
      if (dbService.db.docProperties.get(docId)) {
        dbService.db.docProperties.update(docId, patch);
      } else if (kind) {
        dbService.db.docProperties.create({ id: docId, ...patch });
      }
    },
    [dbService]
  );
};

export const useEmployees = () => {
  const dbService = useService(WorkspaceDBService);
  const rows = useTable<Employee>(db => db.employees);
  const employees = useMemo(
    () =>
      rows
        .filter(e => e && e.name && !e.archived)
        .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)),
    [rows]
  );
  const create = useCallback(
    (data: Omit<Employee, 'id'> & { id?: string }) =>
      dbService.db.employees.create({ createdAt: Date.now(), ...data }),
    [dbService]
  );
  const update = useCallback(
    (id: string, patch: Partial<Employee>) =>
      dbService.db.employees.update(id, patch),
    [dbService]
  );
  return { employees, create, update };
};

export const useEmployee = (id: string | undefined) => {
  const { employees, update } = useEmployees();
  const employee = useMemo(
    () => employees.find(e => e.id === id) ?? null,
    [employees, id]
  );
  return { employee, update };
};

export const useTimeEntries = (employeeId: string | undefined) => {
  const dbService = useService(WorkspaceDBService);
  const rows = useTable<EmployeeTimeEntry>(db => db.employeeTimeEntries);
  const entries = useMemo(
    () =>
      rows
        .filter(r => r && r.employeeId === employeeId)
        .sort((a, b) => b.start - a.start),
    [rows, employeeId]
  );
  const add = useCallback(
    (data: Omit<EmployeeTimeEntry, 'id'>) =>
      dbService.db.employeeTimeEntries.create(data),
    [dbService]
  );
  const update = useCallback(
    (id: string, patch: Partial<EmployeeTimeEntry>) =>
      dbService.db.employeeTimeEntries.update(id, patch),
    [dbService]
  );
  const remove = useCallback(
    (id: string) => dbService.db.employeeTimeEntries.delete(id),
    [dbService]
  );
  return { entries, add, update, remove };
};

export const useAgenda = (employeeId: string | undefined) => {
  const dbService = useService(WorkspaceDBService);
  const rows = useTable<EmployeeAgendaTask>(db => db.employeeAgenda);
  const checkRows = useTable<EmployeeAgendaCheck>(
    db => db.employeeAgendaChecks
  );
  const tasks = useMemo(
    () => rows.filter(r => r && r.employeeId === employeeId && !r.archived),
    [rows, employeeId]
  );
  const checks = useMemo(
    () => checkRows.filter(r => r && r.employeeId === employeeId),
    [checkRows, employeeId]
  );
  const addTask = useCallback(
    (data: Omit<EmployeeAgendaTask, 'id' | 'employeeId'>) =>
      employeeId
        ? dbService.db.employeeAgenda.create({ employeeId, ...data })
        : undefined,
    [dbService, employeeId]
  );
  const updateTask = useCallback(
    (id: string, patch: Partial<EmployeeAgendaTask>) =>
      dbService.db.employeeAgenda.update(id, patch),
    [dbService]
  );
  const removeTask = useCallback(
    (id: string) => dbService.db.employeeAgenda.update(id, { archived: true }),
    [dbService]
  );
  const setDone = useCallback(
    (taskId: string, date: string, done: boolean) => {
      if (!employeeId) return;
      const id = checkId(taskId, date);
      const patch = { done, doneAt: done ? Date.now() : undefined };
      if (dbService.db.employeeAgendaChecks.get(id)) {
        dbService.db.employeeAgendaChecks.update(id, patch);
      } else {
        dbService.db.employeeAgendaChecks.create({
          id,
          employeeId,
          taskId,
          date,
          ...patch,
        });
      }
    },
    [dbService, employeeId]
  );
  return { tasks, checks, addTask, updateTask, removeTask, setDone };
};

/** Who is looking: their account ID and whether they manage the workspace */
export const useViewer = () => {
  const auth = useService(AuthService);
  const permission = useService(WorkspacePermissionService).permission;
  const account = useLiveData(auth.session.account$);
  const isOwner = useLiveData(permission.isOwner$);
  const isAdmin = useLiveData(permission.isAdmin$);
  return {
    userId: account?.id ?? null,
    isManager: !!(isOwner || isAdmin),
    isOwner: !!isOwner,
  };
};
