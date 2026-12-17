// EclipSes: MCP tools for the "Pendências" flow — comments with write access
// (same content the app stores) and the rows of a pendências page (a database
// block with a "Status" select whose titles link to one ticket page per row).
import * as Y from 'yjs';

import type { DocWriter } from '../../../core/doc';
import {
  attachmentsOf,
  commentSnapshot,
  commentText,
  type Delta,
} from './comment-content';
import {
  type AiEmployeeRow,
  aiProfiles,
  AS_PROFILE_HINT,
  asProfileSchema,
} from './eclipses-tools-ai';
import {
  blocksOf,
  cellsMap,
  childrenOf,
  type Column,
  type EclipsesContentContext,
  flavourOf,
  newBlock,
  readColumns,
  setCells,
  textOf,
} from './eclipses-tools-content';
import type {
  WorkspaceMcpToolDefinition,
  WorkspaceMcpToolResult,
} from './provider';
import {
  applyChildIcon,
  tableDelete,
  tableRow,
  tableRows,
  tableUpsert,
} from './workspace-data';

export type EclipsesPendenciasContext = EclipsesContentContext & {
  writer: DocWriter;
  /** Tells the open apps that the comments of a document changed. */
  commentChanged: (docId: string) => void;
};

type Args = Record<string, unknown>;
type Block = Y.Map<unknown>;

const PENDENCY_TABLE = 'pendencyAssignments';
const EMPLOYEES_TABLE = 'employees';
const STATUS_NAMES = ['Nova', 'Atualizada', 'Respondida', 'Resolvida'];

const FLOW = `Fluxo de Pendências: cada linha é um ticket; o título da linha é um link para a página do ticket (fora da barra lateral), onde a conversa acontece nos comentários. Status: "Nova" (pendência criada, ninguém respondeu), "Atualizada" (o atendimento trouxe informação nova, por comentário na página do ticket), "Respondida" (o dono/equipe respondeu nos comentários — leia com list_comments e aja), "Resolvida" (encerrada; "Resolvida em" é preenchida sozinha).`;

function text(value: unknown): WorkspaceMcpToolResult {
  return {
    content: [
      {
        type: 'text',
        text: typeof value === 'string' ? value : JSON.stringify(value),
      },
    ],
  };
}

function failure(message: string): WorkspaceMcpToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

function str(args: Args, key: string, required = true): string | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === '') {
    if (required) throw new Error(`"${key}" is required`);
    return undefined;
  }
  if (typeof value !== 'string') throw new Error(`"${key}" must be a string`);
  return value;
}

export const normalizeName = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

// ------------------------------------------------------- pendências page ---

const isStatusColumn = (c: Column) =>
  c.type === 'select' && normalizeName(c.name ?? '') === 'status';

function pendencyDatabase(doc: Y.Doc): Block {
  const block = [...blocksOf(doc).values()].find(
    (b): b is Block =>
      b instanceof Y.Map &&
      flavourOf(b) === 'affine:database' &&
      readColumns(b).some(isStatusColumn)
  );
  if (!block) {
    throw new Error(
      'This page has no pendências database (a database with a "Status" select column)'
    );
  }
  return block;
}

function columnByName(columns: Column[], key: string) {
  const wanted = normalizeName(key);
  return (
    columns.find(c => c.id === key) ??
    columns.find(c => normalizeName(c.name ?? '') === wanted)
  );
}

function findNamed(columns: Column[], names: string[], type?: string) {
  return columns.find(
    c =>
      names.includes(normalizeName(c.name ?? '')) && (!type || c.type === type)
  );
}

function titleDelta(text: unknown): Delta[] {
  if (text instanceof Y.Text) return text.toDelta() as Delta[];
  return typeof text === 'string' ? [{ insert: text }] : [];
}

function referenceOf(text: unknown): string | undefined {
  const ref = titleDelta(text).find(d => d.attributes?.reference)?.attributes
    ?.reference as { pageId?: string } | undefined;
  return ref?.pageId;
}

function cellJSON(value: unknown) {
  if (value instanceof Y.AbstractType) return value.toJSON();
  return value;
}

/** Converts field values by column name to cells by column ID. */
function resolveFields(block: Block, fields: Record<string, unknown>) {
  const columns = readColumns(block);
  const cells: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    const column = columnByName(columns, key);
    if (!column) {
      throw new Error(
        `Column "${key}" not found. Columns: ${columns
          .filter(c => c.type !== 'title')
          .map(c => c.name)
          .join(', ')}`
      );
    }
    if (column.type === 'title') {
      throw new Error(`"${column.name}" is the title; use "title" instead`);
    }
    if (
      (column.type === 'select' || column.type === 'multi-select') &&
      value !== null &&
      value !== undefined
    ) {
      const options = column.data?.options ?? [];
      const names = Array.isArray(value) ? value : [value];
      for (const name of names) {
        const ok = options.some(
          o =>
            o.id === name || normalizeName(o.value) === normalizeName(`${name}`)
        );
        if (!ok) {
          throw new Error(
            `"${name}" is not an option of "${column.name}". Options: ${options
              .map(o => o.value)
              .join(', ')}`
          );
        }
      }
      // the option's own spelling, so the stored ID is reused
      const fix = (name: unknown) =>
        options.find(
          o =>
            o.id === name || normalizeName(o.value) === normalizeName(`${name}`)
        )!.value;
      cells[column.id] = Array.isArray(value) ? value.map(fix) : fix(value);
      continue;
    }
    cells[column.id] = value;
  }
  return cells;
}

/** Fills "Resolvida em" when the status becomes "Resolvida" (as the app does). */
function withResolvedAt(block: Block, cells: Record<string, unknown>) {
  const columns = readColumns(block);
  const status = columns.find(isStatusColumn);
  const resolvedAt = findNamed(columns, ['resolvida em'], 'date');
  if (!status || !resolvedAt || resolvedAt.id in cells) return cells;
  const value = cells[status.id];
  if (typeof value === 'string' && normalizeName(value) === 'resolvida') {
    return { ...cells, [resolvedAt.id]: Date.now() };
  }
  return cells;
}

/**
 * EclipSes: the field configuration a pendências page saved in the app (board
 * settings: `docProperties.eclipsesPendencyConfig`, JSON). null: defaults
 * (only Responsável and Status are required).
 */
type PendencyFieldConfig = {
  id: string;
  top?: boolean;
  ask?: boolean;
  required?: boolean;
};

function parsePendencyConfig(raw: unknown): PendencyFieldConfig[] | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const value = JSON.parse(raw) as { fields?: unknown };
    return Array.isArray(value?.fields)
      ? (value.fields as PendencyFieldConfig[]).filter(
          f => f && typeof f.id === 'string'
        )
      : null;
  } catch {
    return null;
  }
}

const isResponsibleColumn = (c: Column) =>
  normalizeName(c.name ?? '') === 'responsavel';

/** EclipSes: "Voltar para" — a person, like Responsável */
const isReturnToColumn = (c: Column) =>
  (c.type === 'select' || c.type === 'rich-text') &&
  normalizeName(c.name ?? '') === 'voltar para';

/** names of the configured fields (in order) of a pendências database */
function describeConfig(
  columns: Column[],
  config: PendencyFieldConfig[] | null
) {
  const named = (ids: string[]) =>
    ids
      .map(id => columns.find(c => c.id === id)?.name)
      .filter((n): n is string => !!n);
  const locked = columns
    .filter(c => isStatusColumn(c) || isResponsibleColumn(c))
    .map(c => c.id);
  const ofKind = (key: 'top' | 'ask' | 'required') => [
    ...new Set([
      ...locked,
      ...(config ?? []).filter(f => f[key]).map(f => f.id),
    ]),
  ];
  return {
    saved: !!config,
    top_fields: config ? named(ofKind('top')) : null,
    ask_fields: config ? named(ofKind('ask')) : null,
    required_fields: named(ofKind('required')),
  };
}

type EmployeeRow = {
  id: string;
  name?: string;
  userId?: string;
  ai?: boolean;
};
type Actor = (AiEmployeeRow & { userId: string }) | null;
type AssignmentRow = {
  id: string;
  docId: string;
  rowId: string;
  employeeId?: string;
  userId?: string;
  assignedAt?: number;
  assignedBy?: string;
  /** EclipSes: "Voltar para" (the app stores it with the assignment) */
  returnToEmployeeId?: string;
  returnToUserId?: string;
};

export function buildEclipsesPendenciasTools(
  ctx: EclipsesPendenciasContext
): WorkspaceMcpToolDefinition[] {
  const { userId, workspaceId, data, ac, db, models, writer } = ctx;
  const tools: WorkspaceMcpToolDefinition[] = [];

  const define = (
    name: string,
    title: string,
    description: string,
    properties: Record<string, unknown>,
    required: string[],
    handler: (args: Args) => Promise<unknown>,
    access: 'read' | 'write' = 'read'
  ) => {
    if (access !== 'read' && !ctx.readWrite) return;
    tools.push({
      name,
      title,
      description,
      inputSchema: {
        type: 'object',
        properties,
        required,
        additionalProperties: false,
      },
      execute: async (args, options) => {
        if (options.signal.aborted) return failure('Request aborted.');
        try {
          if (access === 'write') {
            await ac
              .user(userId)
              .workspace(workspaceId)
              .assert('Workspace.CreateDoc');
          }
          return text(await handler(args ?? {}));
        } catch (error) {
          return failure(
            `${name} failed: ${error instanceof Error ? error.message : 'unknown error'}`
          );
        }
      },
    });
  };

  const can = async (
    docId: string,
    action: 'Doc.Read' | 'Doc.Update' | 'Doc.Comments.Create'
  ) => {
    const ok = await ac
      .user(userId)
      .workspace(workspaceId)
      .doc(docId)
      .can(action);
    if (!ok) throw new Error(`Document ${docId} not found`);
  };

  /** Title and trash state of every page, from the workspace root doc. */
  const pageIndex = async () => {
    const root = await data.loadOrEmpty(workspaceId, workspaceId);
    const pages = root.getMap<unknown>('meta').get('pages');
    const index = new Map<string, { title: string; trash: boolean }>();
    if (pages instanceof Y.Array) {
      for (const page of pages.toArray()) {
        if (!(page instanceof Y.Map)) continue;
        index.set(String(page.get('id')), {
          title: String(page.get('title') ?? ''),
          trash: page.get('trash') === true,
        });
      }
    }
    return index;
  };

  const tableDoc = (table: string) => data.tableDocId(workspaceId, table);
  const profiles = aiProfiles(ctx);
  /** The AI employee of `as_profile` (null: act as the token user). */
  const actorOf = (args: Args): Promise<Actor> =>
    profiles.resolve(str(args, 'as_profile', false));

  const employees = async () =>
    tableRows(
      await data.loadOrEmpty(workspaceId, tableDoc(EMPLOYEES_TABLE))
    ) as EmployeeRow[];

  /** EclipSes: the saved field configuration of a pendências page */
  const pendencyConfig = async (docId: string) => {
    const properties = tableRows(
      await data.loadOrEmpty(workspaceId, tableDoc('docProperties'))
    ) as { id: string; eclipsesPendencyConfig?: string }[];
    return parsePendencyConfig(
      properties.find(p => p.id === docId)?.eclipsesPendencyConfig
    );
  };

  // -------------------------------------------------------------- comments ---

  define(
    'list_comments',
    'List Comments',
    `Lists the comments of a document, oldest first, with the full text of each comment and of every reply (markdown-like), author (id and name), dates, resolved state and the quoted text ("preview"). Use it on a ticket page to read what the owner answered. ${FLOW}`,
    {
      doc_id: { type: 'string' },
      include_resolved: {
        type: 'boolean',
        description: 'Default true. false hides resolved comments.',
      },
    },
    ['doc_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      await can(docId, 'Doc.Read');
      const comments = await models.comment.list(workspaceId, docId, {
        take: 200,
      });
      const users = await models.user.getPublicUsersMap([
        ...comments,
        ...comments.flatMap(c => c.replies),
      ]);
      const author = (id: string) => ({
        user_id: id,
        name: users.get(id)?.name ?? null,
      });
      return {
        doc_id: docId,
        comments: comments
          .filter(c => args.include_resolved !== false || !c.resolved)
          .reverse()
          .map(comment => ({
            comment_id: comment.id,
            author: author(comment.userId),
            created_at: comment.createdAt,
            updated_at: comment.updatedAt,
            resolved: comment.resolved,
            preview: (comment.content as { preview?: string })?.preview ?? '',
            text: commentText(comment.content),
            attachments: attachmentsOf(comment.content),
            replies: comment.replies.map(reply => ({
              reply_id: reply.id,
              author: author(reply.userId),
              created_at: reply.createdAt,
              updated_at: reply.updatedAt,
              text: commentText(reply.content),
              attachments: attachmentsOf(reply.content),
            })),
          })),
      };
    }
  );

  define(
    'add_comment',
    'Add Comment',
    `Adds a comment to a document (the whole page, not anchored to a piece of text), as the user of this MCP token. It shows in the app's comment panel like any other comment. "text" is plain text or simple markdown: one block per line (paragraphs, "- " lists, "1. " lists, "- [ ] " to-dos, "> " quotes, "# " headings) with **bold**, *italic*, \`code\`, ~~strike~~ and [links](https://…). Use reply_comment to answer inside an existing thread. ${AS_PROFILE_HINT} ${FLOW}`,
    {
      doc_id: { type: 'string' },
      text: { type: 'string' },
      quote: {
        type: 'string',
        description:
          'Text shown above the comment as what it refers to. Default: the document title.',
      },
      as_profile: asProfileSchema,
    },
    ['doc_id', 'text'],
    async args => {
      const docId = str(args, 'doc_id')!;
      const body = str(args, 'text')!;
      await can(docId, 'Doc.Comments.Create');
      const actor = await actorOf(args);
      const quote =
        str(args, 'quote', false) ?? (await pageIndex()).get(docId)?.title;
      const comment = await models.comment.create({
        workspaceId,
        docId,
        userId: actor?.userId ?? userId,
        content: {
          snapshot: commentSnapshot(body),
          preview: (quote ?? '').slice(0, 300),
          mode: 'page',
          attachments: [],
        },
      });
      ctx.commentChanged(docId);
      return {
        success: true,
        comment_id: comment.id,
        created_at: comment.createdAt,
        as_profile: actor?.id ?? null,
      };
    },
    'write'
  );

  define(
    'reply_comment',
    'Reply to Comment',
    `Replies inside a comment thread, as the user of this MCP token. "text" accepts the same simple markdown as add_comment. A resolved comment is reopened first unless keep_resolved is true. ${AS_PROFILE_HINT} ${FLOW}`,
    {
      comment_id: { type: 'string' },
      text: { type: 'string' },
      keep_resolved: { type: 'boolean' },
      as_profile: asProfileSchema,
    },
    ['comment_id', 'text'],
    async args => {
      const id = str(args, 'comment_id')!;
      const body = str(args, 'text')!;
      const comment = await models.comment.get(id);
      if (!comment || comment.workspaceId !== workspaceId) {
        throw new Error('Comment not found');
      }
      await can(comment.docId, 'Doc.Comments.Create');
      const actor = await actorOf(args);
      if (comment.resolved && args.keep_resolved !== true) {
        await models.comment.resolve({ id, resolved: false });
      }
      const reply = await models.comment.createReply({
        commentId: id,
        userId: actor?.userId ?? userId,
        content: { snapshot: commentSnapshot(body), attachments: [] },
      });
      ctx.commentChanged(comment.docId);
      return {
        success: true,
        reply_id: reply.id,
        doc_id: comment.docId,
        created_at: reply.createdAt,
        as_profile: actor?.id ?? null,
      };
    },
    'write'
  );

  // ------------------------------------------------------------ pendências ---

  const fieldsSchema = {
    type: 'object',
    description:
      'Values by column name (accents and case ignored) or column ID. select: the option name (must exist; Status is one of Nova, Atualizada, Respondida, Resolvida); date: ms timestamp or ISO 8601; rich-text: string; link: URL string; checkbox: boolean; number: number. null clears the cell.',
  };
  // EclipSes: "Voltar para" is a person, like the responsible
  const returnToSchema = {
    type: 'string',
    description:
      '"Voltar para" (who the pendência goes back to): employee name or ID, the name or user ID of a workspace owner/admin, or "me". Stored like the app does (a person, with the name written in the "Voltar para" column; a select column gets the option created when missing). Empty string clears it. A "Voltar para" value in "fields" is treated the same way.',
  };
  const responsibleSchema = {
    type: 'string',
    description:
      'Who handles it: employee name or employee ID (from the Funcionários table), the name or user ID of a workspace owner/admin (anyone can send a pendência to them), or "me" (the as_profile AI employee, or the employee linked to the token user). Writes the assignment the app uses and the "Responsável" text. Empty string clears it.',
  };

  /** EclipSes: owners and admins of the workspace (name and user ID) */
  const managers = async () => {
    const members = await db.workspaceMember.findMany({
      where: { workspaceId },
      select: { userId: true, role: true, user: { select: { name: true } } },
    });
    return members
      .filter(m => /^(owner|admin)$/i.test(String(m.role ?? '')))
      .map(m => ({ userId: m.userId, name: m.user?.name ?? '' }));
  };

  /**
   * EclipSes: a person by employee ID/name, owner/admin user ID/name or "me"
   * (the as_profile AI employee, or the token user's employee).
   */
  const resolvePerson = async (
    who: string,
    actor: Actor
  ): Promise<
    { employee: EmployeeRow } | { manager: { userId: string; name: string } }
  > => {
    const list = await employees();
    const me = ['me', 'eu'].includes(normalizeName(who));
    const employee = me
      ? actor
        ? list.find(e => e.id === actor.id)
        : list.find(e => e.userId === userId)
      : (list.find(e => e.id === who) ??
        list.find(e => normalizeName(e.name ?? '') === normalizeName(who)));
    if (!employee && me) {
      throw new Error(
        'No employee is linked to this MCP token user; pass as_profile or a name'
      );
    }
    if (employee) return { employee };
    // an owner or admin of the workspace (not an employee)
    const admins = await managers();
    const manager =
      admins.find(m => m.userId === who) ??
      admins.find(m => normalizeName(m.name) === normalizeName(who));
    if (manager) return { manager };
    throw new Error(
      `Employee "${who}" not found. Admins: ${admins
        .map(m => m.name)
        .filter(Boolean)
        .join(', ')}. Employees: ${list
        .map(e => e.name)
        .filter(Boolean)
        .join(', ')}`
    );
  };

  /** Sets (or clears) who handles a row: pendencyAssignments + text cell. */
  const assign = async (
    docId: string,
    block: Block,
    rowId: string,
    who: string,
    actor: Actor
  ) => {
    const id = `${docId}:${rowId}`;
    const columns = readColumns(block);
    const responsible = findNamed(columns, ['responsavel']);
    if (!who.trim()) {
      await data.mutate(
        workspaceId,
        tableDoc(PENDENCY_TABLE),
        userId,
        doc => {
          // EclipSes: the record also keeps "Voltar para"
          const current = tableRow(doc, id) as AssignmentRow | null;
          if (current?.returnToEmployeeId || current?.returnToUserId) {
            tableUpsert(doc, id, {
              employeeId: null,
              userId: null,
              assignedAt: null,
              assignedBy: null,
            });
          } else {
            tableDelete(doc, id, 'id');
          }
        },
        { create: true }
      );
      return responsible ? { [responsible.id]: null } : {};
    }
    const person = await resolvePerson(who, actor);
    const patch =
      'employee' in person
        ? {
            employeeId: person.employee.id,
            userId: person.employee.userId ?? null,
          }
        : { employeeId: null, userId: person.manager.userId };
    await data.mutate(
      workspaceId,
      tableDoc(PENDENCY_TABLE),
      userId,
      doc =>
        tableUpsert(doc, id, {
          id,
          docId,
          rowId,
          ...patch,
          assignedAt: Date.now(),
          assignedBy: actor?.userId ?? userId,
        }),
      { create: true }
    );
    const name =
      'employee' in person
        ? (person.employee.name ?? '')
        : (person.manager.name ?? '');
    return responsible && responsible.type === 'rich-text'
      ? { [responsible.id]: name }
      : {};
  };

  /**
   * EclipSes: sets (or clears) "Voltar para" of a row — the person in
   * pendencyAssignments (returnToEmployeeId / returnToUserId) and the name in
   * the "Voltar para" cell (a select gets the option created when missing).
   */
  const setReturnTo = async (
    docId: string,
    block: Block,
    rowId: string,
    who: string,
    actor: Actor
  ) => {
    const id = `${docId}:${rowId}`;
    const column = readColumns(block).find(isReturnToColumn);
    if (!who.trim()) {
      await data.mutate(
        workspaceId,
        tableDoc(PENDENCY_TABLE),
        userId,
        doc => {
          const current = tableRow(doc, id) as AssignmentRow | null;
          if (!current) return;
          if (current.employeeId || current.userId) {
            tableUpsert(doc, id, {
              returnToEmployeeId: null,
              returnToUserId: null,
            });
          } else {
            tableDelete(doc, id, 'id');
          }
        },
        { create: true }
      );
      return column ? { [column.id]: null } : {};
    }
    if (!column) {
      throw new Error('This pendências database has no "Voltar para" column');
    }
    const person = await resolvePerson(who, actor);
    await data.mutate(
      workspaceId,
      tableDoc(PENDENCY_TABLE),
      userId,
      doc =>
        tableUpsert(doc, id, {
          id,
          docId,
          rowId,
          ...('employee' in person
            ? {
                returnToEmployeeId: person.employee.id,
                returnToUserId: person.employee.userId ?? null,
              }
            : {
                returnToEmployeeId: null,
                returnToUserId: person.manager.userId,
              }),
        }),
      { create: true }
    );
    const name =
      'employee' in person
        ? (person.employee.name ?? '')
        : (person.manager.name ?? '');
    return { [column.id]: name || null };
  };

  /**
   * EclipSes: "Voltar para" given in `fields` goes through setReturnTo (a
   * person, not a fixed option); `return_to` wins when both are given.
   */
  const splitReturnTo = (
    columns: Column[],
    args: Args
  ): { fields: Record<string, unknown>; returnTo?: string } => {
    const fields = { ...(args.fields as Record<string, unknown> | undefined) };
    let returnTo =
      typeof args.return_to === 'string' ? args.return_to : undefined;
    for (const key of Object.keys(fields)) {
      const column = columnByName(columns, key);
      if (!column || !isReturnToColumn(column)) continue;
      const value = fields[key];
      delete fields[key];
      if (returnTo === undefined) {
        returnTo = value === null || value === undefined ? '' : String(value);
      }
    }
    return { fields, returnTo };
  };

  define(
    'pendencias_list',
    'List Pendências',
    `Lists the rows of a pendências page (the database with a "Status" column): row_id, title (for a row whose title links to a ticket page: that page's title and ticket_doc_id), every column by name, the responsible (assignment made in the app, or the "Responsável" text), return_to ("Voltar para": the person picked in the app, or resolved from the cell's name) and the comments of the ticket page (count, unresolved, last activity). ${FLOW}`,
    {
      doc_id: {
        type: 'string',
        description: 'ID of the pendências page.',
      },
      status: {
        type: 'array',
        items: { type: 'string' },
        description: `Only rows with one of these statuses (${STATUS_NAMES.join(', ')}).`,
      },
    },
    ['doc_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      await can(docId, 'Doc.Read');
      const doc = await data.load(workspaceId, docId);
      if (!doc) throw new Error(`Document ${docId} not found`);
      const block = pendencyDatabase(doc);
      const blocks = blocksOf(doc);
      const columns = readColumns(block);
      const cells = cellsMap(block);
      const status = columns.find(isStatusColumn)!;
      const titleColumn = columns.find(c => c.type === 'title');
      const wanted = Array.isArray(args.status)
        ? (args.status as unknown[]).map(s => normalizeName(String(s)))
        : null;

      const pages = await pageIndex();
      const staff = await employees();
      const assignments = new Map(
        (
          tableRows(
            await data.loadOrEmpty(workspaceId, tableDoc(PENDENCY_TABLE))
          ) as AssignmentRow[]
        )
          .filter(a => a.docId === docId)
          .map(a => [a.rowId, a])
      );
      const returnToColumn = columns.find(isReturnToColumn);
      // EclipSes: owners/admins (names of "Voltar para" accounts), on demand
      let admins: { userId: string; name: string }[] | null = null;
      const adminList = async () => (admins ??= await managers());

      const decode = (column: Column, value: unknown) => {
        const options = column.data?.options ?? [];
        const name = (id: unknown) =>
          options.find(o => o.id === id)?.value ?? id;
        const raw = cellJSON(value);
        if (raw === undefined || raw === null) return null;
        switch (column.type) {
          case 'select':
            return name(raw);
          case 'multi-select':
            return Array.isArray(raw) ? raw.map(name) : [];
          case 'date':
            return typeof raw === 'number' ? new Date(raw).toISOString() : null;
          default:
            return raw;
        }
      };

      const rowIds = childrenOf(block).toArray();
      if (
        rowIds.some(id => assignments.get(id)?.returnToUserId) ||
        returnToColumn
      ) {
        await adminList();
      }
      /** EclipSes: "Voltar para" resolved to a person */
      const returnToOf = (rowId: string, text: string) => {
        const a = assignments.get(rowId);
        const byEmployee = a?.returnToEmployeeId
          ? staff.find(e => e.id === a.returnToEmployeeId)
          : undefined;
        if (byEmployee || a?.returnToUserId) {
          const admin = a?.returnToUserId
            ? admins?.find(m => m.userId === a.returnToUserId)
            : undefined;
          return {
            name: byEmployee?.name ?? (admin?.name || text || null),
            employee_id: byEmployee?.id ?? null,
            user_id: a?.returnToUserId ?? byEmployee?.userId ?? null,
            ai: byEmployee?.ai === true,
            source: 'assignment',
          };
        }
        if (!text) return null;
        const employee = staff.find(
          e => normalizeName(e.name ?? '') === normalizeName(text)
        );
        const admin = employee
          ? undefined
          : admins?.find(m => normalizeName(m.name) === normalizeName(text));
        return {
          name: employee?.name ?? admin?.name ?? text,
          employee_id: employee?.id ?? null,
          user_id: employee?.userId ?? admin?.userId ?? null,
          ai: employee?.ai === true,
          source: 'text',
        };
      };

      const rows = rowIds
        .map(rowId => {
          const row = blocks.get(rowId);
          const titleText = row instanceof Y.Map ? row.get('prop:text') : '';
          const ticket = referenceOf(titleText);
          const rowCells = cells.get(rowId);
          const fields: Record<string, unknown> = {};
          for (const column of columns) {
            if (column.type === 'title') continue;
            const cell =
              rowCells instanceof Y.Map ? rowCells.get(column.id) : undefined;
            fields[column.name] = decode(
              column,
              cell instanceof Y.Map ? cell.get('value') : undefined
            );
          }
          const assignment = assignments.get(rowId);
          const employee = assignment?.employeeId
            ? staff.find(e => e.id === assignment.employeeId)
            : undefined;
          const responsibleText = String(
            fields[findNamed(columns, ['responsavel'])?.name ?? ''] ?? ''
          ).trim();
          return {
            row_id: rowId,
            title: ticket
              ? (pages.get(ticket)?.title ?? textOf(titleText).trim())
              : textOf(titleText).trim(),
            ticket_doc_id: ticket ?? null,
            ticket_in_trash: ticket ? (pages.get(ticket)?.trash ?? null) : null,
            status: fields[status.name] ?? null,
            responsible:
              assignment?.employeeId || assignment?.userId
                ? {
                    name: employee?.name ?? (responsibleText || null),
                    employee_id: assignment.employeeId ?? null,
                    user_id: assignment.userId ?? employee?.userId ?? null,
                    ai: employee?.ai === true,
                    assigned_at: assignment.assignedAt
                      ? new Date(assignment.assignedAt).toISOString()
                      : null,
                    source: 'assignment',
                  }
                : responsibleText
                  ? { name: responsibleText, source: 'text' }
                  : null,
            return_to: returnToOf(
              rowId,
              returnToColumn
                ? String(fields[returnToColumn.name] ?? '').trim()
                : ''
            ),
            fields,
          };
        })
        .filter(
          row =>
            !wanted ||
            (typeof row.status === 'string' &&
              wanted.includes(normalizeName(row.status)))
        );

      // comment activity of the ticket pages
      const ticketIds = [
        ...new Set(rows.map(r => r.ticket_doc_id).filter(Boolean)),
      ] as string[];
      const activity = new Map<
        string,
        {
          count: number;
          unresolved: number;
          replies: number;
          last: Date | null;
        }
      >();
      if (ticketIds.length) {
        const [comments, replies] = await Promise.all([
          db.comment.findMany({
            where: {
              workspaceId,
              docId: { in: ticketIds },
              deletedAt: null,
            },
            select: { docId: true, resolved: true, createdAt: true },
          }),
          db.reply.findMany({
            where: {
              workspaceId,
              docId: { in: ticketIds },
              deletedAt: null,
            },
            select: { docId: true, createdAt: true },
          }),
        ]);
        const entry = (id: string) => {
          let value = activity.get(id);
          if (!value) {
            value = { count: 0, unresolved: 0, replies: 0, last: null };
            activity.set(id, value);
          }
          return value;
        };
        for (const c of comments) {
          const e = entry(c.docId);
          e.count++;
          if (!c.resolved) e.unresolved++;
          if (!e.last || c.createdAt > e.last) e.last = c.createdAt;
        }
        for (const r of replies) {
          const e = entry(r.docId);
          e.replies++;
          if (!e.last || r.createdAt > e.last) e.last = r.createdAt;
        }
      }

      return {
        doc_id: docId,
        database_id: String(block.get('sys:id')),
        title_column: titleColumn?.name ?? null,
        // fields the app shows at the top of a ticket, asks and requires
        config: describeConfig(columns, await pendencyConfig(docId)),
        columns: columns
          .filter(c => c.type !== 'title')
          .map(c => ({
            name: c.name,
            type: c.type,
            options: c.data?.options?.map(o => o.value),
          })),
        rows: rows.map(row => {
          const a = row.ticket_doc_id
            ? activity.get(row.ticket_doc_id)
            : undefined;
          return {
            ...row,
            comments: row.ticket_doc_id
              ? {
                  count: a?.count ?? 0,
                  unresolved: a?.unresolved ?? 0,
                  replies: a?.replies ?? 0,
                  last_activity_at: a?.last ?? null,
                }
              : null,
          };
        }),
      };
    }
  );

  define(
    'pendencia_create',
    'Create Pendência',
    `Creates a pendência: a ticket page (title + markdown body, kept out of the sidebar) and a row in the pendências database whose title links to that page, with the given column values. Status defaults to "Nova". Returns row_id and ticket_doc_id; follow-ups go as comments on the ticket page (add_comment). ${AS_PROFILE_HINT} ${FLOW}`,
    {
      doc_id: { type: 'string', description: 'ID of the pendências page.' },
      title: { type: 'string', description: 'Short summary (ticket title).' },
      body: {
        type: 'string',
        description: 'Markdown body of the ticket page (no H1 title).',
      },
      fields: fieldsSchema,
      responsible: {
        ...responsibleSchema,
        description: `${responsibleSchema.description} Default (required field): whoever creates it ("me").`,
      },
      return_to: returnToSchema,
      as_profile: asProfileSchema,
    },
    ['doc_id', 'title'],
    async args => {
      const docId = str(args, 'doc_id')!;
      const title = str(args, 'title')!
        .replace(/[\r\n]+/g, ' ')
        .trim();
      if (!title) throw new Error('"title" is required');
      const body = (str(args, 'body', false) ?? '').replace(
        /^[ \t]{0,3}#\s+[^\n]*#*\s*\n*/,
        ''
      );
      await can(docId, 'Doc.Update');
      const actor = await actorOf(args);

      // validate the fields before creating anything
      const page = await data.load(workspaceId, docId);
      if (!page) throw new Error(`Document ${docId} not found`);
      const columns = readColumns(pendencyDatabase(page));
      // EclipSes: "Voltar para" is a person (return_to or fields)
      const { fields, returnTo } = splitReturnTo(columns, args);
      const status = columns.find(isStatusColumn)!;
      if (!Object.keys(fields).some(k => columnByName(columns, k) === status)) {
        fields[status.name] = 'Nova';
      }
      resolveFields(pendencyDatabase(page), fields);

      // EclipSes: the fields the page's configuration requires (Status has a
      // default; Responsável defaults to whoever creates it)
      const required = describeConfig(
        columns,
        await pendencyConfig(docId)
      ).required_fields.filter(name => {
        const column = columnByName(columns, name);
        return (
          !!column && !isStatusColumn(column) && !isResponsibleColumn(column)
        );
      });
      const given = (name: string) =>
        Object.entries(fields).some(([key, value]) => {
          if (columnByName(columns, key) !== columnByName(columns, name)) {
            return false;
          }
          if (value === null || value === undefined) return false;
          if (typeof value === 'string') return !!value.trim();
          if (Array.isArray(value)) return value.length > 0;
          return true;
        });
      const missing = required.filter(name => {
        const column = columnByName(columns, name);
        if (column && isReturnToColumn(column)) return !returnTo?.trim();
        return !given(name);
      });
      if (missing.length) {
        throw new Error(
          `Required fields missing (page configuration): ${missing.join(', ')}`
        );
      }

      // EclipSes: a wrong "Voltar para" fails before anything is created
      if (returnTo?.trim()) {
        if (!columns.some(isReturnToColumn)) {
          throw new Error(
            'This pendências database has no "Voltar para" column'
          );
        }
        await resolvePerson(returnTo, actor);
      }

      const { docId: ticketId } = await writer.createDoc(
        workspaceId,
        title,
        body,
        userId
      );

      const rowId = await data.mutate(workspaceId, docId, userId, doc => {
        const block = pendencyDatabase(doc);
        const titleText = new Y.Text();
        titleText.insert(0, ' ', {
          reference: { type: 'LinkedPage', pageId: ticketId },
        });
        const { id } = newBlock(
          doc,
          'affine:paragraph',
          1,
          { type: 'text', text: titleText, collapsed: false },
          userId
        );
        childrenOf(block).push([id]);
        setCells(
          block,
          id,
          withResolvedAt(block, resolveFields(block, fields))
        );
        return id;
      });

      // EclipSes: the ticket page is a sub-page of the pendências page: it
      // gets the page's default sub-page icon (set_child_icon)
      await applyChildIcon(data, workspaceId, userId, docId, ticketId).catch(
        () => null
      );

      // EclipSes: Responsável is required — without one, whoever creates it
      // (the as_profile AI employee, the token user's employee, or the token
      // user as owner/admin)
      const explicit = str(args, 'responsible', false);
      let who = explicit;
      if (!who) {
        const staff = await employees();
        who =
          actor || staff.some(e => e.userId === userId) ? 'me' : String(userId);
      }
      let responsibleWarning: string | null = null;
      try {
        const cells = await assign(
          docId,
          pendencyDatabase(page),
          rowId,
          who,
          actor
        );
        if (Object.keys(cells).length) {
          await data.mutate(workspaceId, docId, userId, doc =>
            setCells(pendencyDatabase(doc), rowId, cells)
          );
        }
      } catch (error) {
        if (explicit) throw error;
        responsibleWarning = `Created without a responsible: ${
          error instanceof Error ? error.message : 'unknown error'
        }. Set one with pendencia_update.`;
      }

      // EclipSes: "Voltar para" (a person)
      if (returnTo?.trim()) {
        const cells = await setReturnTo(
          docId,
          pendencyDatabase(page),
          rowId,
          returnTo,
          actor
        );
        await data.mutate(workspaceId, docId, userId, doc =>
          setCells(pendencyDatabase(doc), rowId, cells)
        );
      }

      return {
        success: true,
        row_id: rowId,
        ticket_doc_id: ticketId,
        ...(responsibleWarning ? { warning: responsibleWarning } : {}),
      };
    },
    'write'
  );

  define(
    'pendencia_update',
    'Update Pendência',
    `Changes column values of a pendência row (for example Status), optionally its title (renames the ticket page when the title links to one), the responsible and "Voltar para" (return_to). Setting Status to "Resolvida" also fills "Resolvida em" with now, like the app. ${AS_PROFILE_HINT} ${FLOW}`,
    {
      doc_id: { type: 'string', description: 'ID of the pendências page.' },
      row_id: { type: 'string' },
      fields: fieldsSchema,
      title: { type: 'string' },
      responsible: responsibleSchema,
      return_to: returnToSchema,
      as_profile: asProfileSchema,
    },
    ['doc_id', 'row_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      const rowId = str(args, 'row_id')!;
      await can(docId, 'Doc.Update');
      const actor = await actorOf(args);
      const page = await data.load(workspaceId, docId);
      if (!page) throw new Error(`Document ${docId} not found`);
      const current = pendencyDatabase(page);
      if (!childrenOf(current).toArray().includes(rowId)) {
        throw new Error('row_id is not a row of this pendências database');
      }
      // EclipSes: "Voltar para" is a person (return_to or fields)
      const { fields, returnTo } = splitReturnTo(readColumns(current), args);
      let cells = resolveFields(current, fields);
      if (typeof args.responsible === 'string') {
        cells = {
          ...cells,
          ...(await assign(docId, current, rowId, args.responsible, actor)),
        };
      }
      if (returnTo !== undefined) {
        cells = {
          ...cells,
          ...(await setReturnTo(docId, current, rowId, returnTo, actor)),
        };
      }

      const title =
        typeof args.title === 'string'
          ? args.title.replace(/[\r\n]+/g, ' ').trim()
          : undefined;
      const ticket = referenceOf(blocksOf(page).get(rowId)?.get('prop:text'));
      if (title && ticket) {
        await writer.updateDocMeta(workspaceId, ticket, { title }, userId);
      }

      await data.mutate(workspaceId, docId, userId, doc => {
        const block = pendencyDatabase(doc);
        if (title && !ticket) {
          const row = blocksOf(doc).get(rowId);
          const text = row?.get('prop:text');
          if (text instanceof Y.Text) {
            text.delete(0, text.length);
            text.insert(0, title);
          } else {
            row?.set('prop:text', new Y.Text(title));
          }
        }
        if (Object.keys(cells).length) {
          setCells(block, rowId, withResolvedAt(block, cells));
        }
      });
      return { success: true, ticket_doc_id: ticket ?? null };
    },
    'write'
  );

  define(
    'pendencia_delete',
    'Delete Pendência',
    `Removes a pendência row from the database and its assignment. With also_trash_ticket the ticket page goes to the trash (recoverable with restore_document). Prefer Status "Resolvida" to close a pendência; delete only duplicates or mistakes. ${FLOW}`,
    {
      doc_id: { type: 'string', description: 'ID of the pendências page.' },
      row_id: { type: 'string' },
      also_trash_ticket: { type: 'boolean' },
    },
    ['doc_id', 'row_id'],
    async args => {
      const docId = str(args, 'doc_id')!;
      const rowId = str(args, 'row_id')!;
      await can(docId, 'Doc.Update');
      const ticket = await data.mutate(workspaceId, docId, userId, doc => {
        const block = pendencyDatabase(doc);
        const children = childrenOf(block);
        const index = children.toArray().indexOf(rowId);
        if (index === -1) {
          throw new Error('row_id is not a row of this pendências database');
        }
        const found = referenceOf(blocksOf(doc).get(rowId)?.get('prop:text'));
        children.delete(index, 1);
        cellsMap(block).delete(rowId);
        blocksOf(doc).delete(rowId);
        return found;
      });
      const assignmentDoc = tableDoc(PENDENCY_TABLE);
      if (await data.load(workspaceId, assignmentDoc)) {
        await data.mutate(workspaceId, assignmentDoc, userId, doc =>
          tableDelete(doc, `${docId}:${rowId}`, 'id')
        );
      }
      let trashed = false;
      if (ticket && args.also_trash_ticket === true) {
        await data.mutate(workspaceId, workspaceId, userId, doc => {
          const pages = doc.getMap<unknown>('meta').get('pages');
          const page =
            pages instanceof Y.Array
              ? pages
                  .toArray()
                  .find(
                    (p): p is Y.Map<unknown> =>
                      p instanceof Y.Map && p.get('id') === ticket
                  )
              : undefined;
          if (!page) return;
          page.set('trash', true);
          page.set('trashDate', Date.now());
          trashed = true;
        });
      }
      return { success: true, ticket_doc_id: ticket ?? null, trashed };
    },
    'write'
  );

  return tools;
}
