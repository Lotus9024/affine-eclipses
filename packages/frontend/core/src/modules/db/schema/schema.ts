import type { IconData } from '@affine/component';
import {
  type DBSchemaBuilder,
  f,
  type FieldSchemaBuilder,
  type ORMEntity,
  t,
} from '@toeverything/infra';
import { nanoid } from 'nanoid';

import type { WorkspacePropertyType } from '../../workspace-property';

const integrationType = f.enum('readwise');

export const AFFiNE_WORKSPACE_DB_SCHEMA = {
  folders: {
    id: f.string().primaryKey().optional().default(nanoid),
    parentId: f.string().optional(),
    data: f.string(),
    type: f.string(),
    index: f.string(),
  },
  docProperties: t.document({
    // { [`custom:{customPropertyId}`]: any }
    id: f.string().primaryKey(),
    primaryMode: f.string().optional(),
    edgelessColorTheme: f.string().optional(),
    journal: f.string().optional(),
    pageWidth: f.string().optional(),
    isTemplate: f.boolean().optional(),
    integrationType: integrationType.optional(),
    createdBy: f.string().optional(),
    updatedBy: f.string().optional(),
    // EclipSes: blob key of the page cover image
    cover: f.string().optional(),
    // EclipSes: special page kind ('employees' list, one 'employee',
    // 'pendencias' board or one 'pendencia' ticket page) and,
    // for an employee page, the employee ID
    eclipsesKind: f.string().optional(),
    eclipsesEmployeeId: f.string().optional(),
    // EclipSes: on a 'pendencias' page, the board's field configuration
    // (JSON: which columns show at the top of a ticket, are asked on create,
    // are required, and their order) — components/eclipses/pendencias
    eclipsesPendencyConfig: f.string().optional(),
    // EclipSes: default icon of the sub-pages created inside this page (JSON
    // of the same IconData the explorerIcon table stores) —
    // components/eclipses/sidebar-config/child-icon.tsx
    eclipsesChildIcon: f.string().optional(),
  }),
  docCustomPropertyInfo: {
    id: f.string().primaryKey().optional().default(nanoid),
    name: f.string().optional(),
    type: f.string() as FieldSchemaBuilder<WorkspacePropertyType, false, false>,
    show: f.enum('always-show', 'always-hide', 'hide-when-empty').optional(),
    index: f.string().optional(),
    icon: f.string().optional(),
    additionalData: f.json().optional(),
    isDeleted: f.boolean().optional(),
    // we will keep deleted properties in the database, for override legacy data
  },
  pinnedCollections: {
    collectionId: f.string().primaryKey(),
    index: f.string(),
  },
  // EclipSes: media library (the "Arquivos" page). The row ID is the random
  // secret of the file's public link /api/files/<workspace>/<id>/<name>.
  mediaLibrary: {
    id: f.string().primaryKey(),
    key: f.string(),
    name: f.string(),
    type: f.string().optional(),
    size: f.number().optional(),
    folder: f.string().optional(),
    createdAt: f.number().optional(),
  },
  // EclipSes: employees ("Funcionários") of each brand
  employees: {
    id: f.string().primaryKey().optional().default(nanoid),
    name: f.string(),
    /** small square image (data URL) */
    photo: f.string().optional(),
    /** brand folder name, e.g. "EclipSe MM" */
    brand: f.string().optional(),
    /** the employee's own page */
    pageId: f.string().optional(),
    /** the brand's "Funcionários" page */
    listPageId: f.string().optional(),
    /** AFFiNE account linked to the employee (only they clock in/out) */
    userId: f.string().optional(),
    /** first day of the work cycle (6 = from the 6th to the 5th) */
    cycleStartDay: f.number().optional(),
    /** hours to work in a whole cycle */
    monthlyHours: f.number().optional(),
    /** hours per work day (when set, the goal is daily hours × work days) */
    dailyHours: f.number().optional(),
    /** first work day, "YYYY-MM-DD"; days before it don't count */
    startDate: f.string().optional(),
    /** working weekdays, 0 = Sunday … 6 = Saturday */
    workDays: f.json<number[]>().optional(),
    /** usual shift, "HH:MM" */
    dayStart: f.string().optional(),
    dayEnd: f.string().optional(),
    createdAt: f.number().optional(),
    archived: f.boolean().optional(),
    /** an AI employee (no time clock, goal or hours; keeps the agenda) */
    ai: f.boolean().optional(),
    /** EclipSes: a person without time clock, shift, hours or goal (keeps the agenda) */
    noClock: f.boolean().optional(),
    /** EclipSes: no daily agenda on this brand */
    noAgenda: f.boolean().optional(),
  },
  // EclipSes: clock-in/clock-out records
  employeeTimeEntries: {
    id: f.string().primaryKey().optional().default(nanoid),
    employeeId: f.string(),
    /** ms */
    start: f.number(),
    /** ms; empty while the shift is open */
    end: f.number().optional(),
    pauseMinutes: f.number().optional(),
    note: f.string().optional(),
    createdBy: f.string().optional(),
    editedBy: f.string().optional(),
  },
  // EclipSes: agenda tasks of an employee (recurring or for one day)
  employeeAgenda: {
    id: f.string().primaryKey().optional().default(nanoid),
    employeeId: f.string(),
    title: f.string(),
    /** 'recurring' (on weekdays) or 'once' (on date) */
    kind: f.string().optional(),
    weekdays: f.json<number[]>().optional(),
    /** "YYYY-MM-DD" for a one-day task */
    date: f.string().optional(),
    /** "HH:MM" */
    time: f.string().optional(),
    type: f.string().optional(),
    note: f.string().optional(),
    order: f.number().optional(),
    archived: f.boolean().optional(),
  },
  // EclipSes: a task done (or not) on a day; id = `${taskId}:${date}`
  employeeAgendaChecks: {
    id: f.string().primaryKey(),
    employeeId: f.string(),
    taskId: f.string(),
    /** "YYYY-MM-DD" */
    date: f.string(),
    done: f.boolean().optional(),
    doneAt: f.number().optional(),
    note: f.string().optional(),
  },
  // EclipSes: who handles each row of a "Pendências" database;
  // id = `${docId}:${rowId}`
  pendencyAssignments: {
    id: f.string().primaryKey(),
    docId: f.string(),
    rowId: f.string(),
    employeeId: f.string().optional(),
    /** account of the assignee (a manager assigning to themselves) */
    userId: f.string().optional(),
    assignedAt: f.number().optional(),
    assignedBy: f.string().optional(),
    // EclipSes: "Voltar para" of the row (a person, like the responsible);
    // the name is also written to the "Voltar para" cell
    returnToEmployeeId: f.string().optional(),
    returnToUserId: f.string().optional(),
  },
  explorerIcon: {
    /**
     * ${doc|collection|folder|tag}:${id}
     */
    id: f.string().primaryKey(),
    icon: f.json<IconData>(),
  },
} as const satisfies DBSchemaBuilder;
export type AFFiNEWorkspaceDbSchema = typeof AFFiNE_WORKSPACE_DB_SCHEMA;

export type DocProperties = ORMEntity<AFFiNEWorkspaceDbSchema['docProperties']>;
export type Employee = ORMEntity<AFFiNEWorkspaceDbSchema['employees']>;
export type EmployeeTimeEntry = ORMEntity<
  AFFiNEWorkspaceDbSchema['employeeTimeEntries']
>;
export type EmployeeAgendaTask = ORMEntity<
  AFFiNEWorkspaceDbSchema['employeeAgenda']
>;
export type EmployeeAgendaCheck = ORMEntity<
  AFFiNEWorkspaceDbSchema['employeeAgendaChecks']
>;
export type PendencyAssignment = ORMEntity<
  AFFiNEWorkspaceDbSchema['pendencyAssignments']
>;
export type MediaLibraryFile = ORMEntity<
  AFFiNEWorkspaceDbSchema['mediaLibrary']
>;
export type DocCustomPropertyInfo = ORMEntity<
  AFFiNEWorkspaceDbSchema['docCustomPropertyInfo']
>;

export const AFFiNE_WORKSPACE_USERDATA_DB_SCHEMA = {
  favorite: {
    key: f.string().primaryKey(),
    index: f.string(),
  },
  settings: {
    key: f.string().primaryKey(),
    value: f.json(),
  },
  docIntegrationRef: {
    // docId as primary key
    id: f.string().primaryKey(),
    type: integrationType,
    /**
     * Identify **affine user** and **integration type** and **integration account**
     * Used to quickly find user's all integrations
     */
    integrationId: f.string(),
    refMeta: f.json(),
  },
} as const satisfies DBSchemaBuilder;
export type AFFiNEWorkspaceUserdataDbSchema =
  typeof AFFiNE_WORKSPACE_USERDATA_DB_SCHEMA;
export type DocIntegrationRef = ORMEntity<
  AFFiNEWorkspaceUserdataDbSchema['docIntegrationRef']
>;
