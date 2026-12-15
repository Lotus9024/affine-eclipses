/**
 * EclipSes: tabelas da contabilidade geral, em SQL puro (o fork não altera o schema do Prisma): as
 * tabelas são criadas na partida com `CREATE TABLE IF NOT EXISTS`. Porte do
 * `repositories/nfse-issue-repository.ts` e `nfse-dps-numbering.ts` da EclipSe MM, para o modo
 * "Notas em conjunto" com itens das três empresas.
 *
 * Estados da nota: PLANNED (prévia) → PENDING (confirmada) → SUBMITTING (número reservado, antes do
 * POST) → ISSUED | AMBIGUOUS (conferida pela DPS antes de reenviar) | FAILED; CANCELLED quando o
 * pedido é cancelado ou expira antes do envio.
 */
import { Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

import type { NfseEnvironment } from './nfse/environment';
import {
  dpsNumberFloor,
  NOTE_COMPANIES,
  type NoteCompany,
  type PlanPreview,
} from './plan';

type Tx = Pick<PrismaClient, '$queryRawUnsafe' | '$executeRawUnsafe'>;

export type RequestStatus =
  | 'AWAITING_CONFIRMATION'
  | 'RUNNING'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'NOTHING_TO_ISSUE';

export interface IssueRequest {
  id: string;
  workspaceId: string;
  month: string;
  environment: NfseEnvironment;
  serie: number;
  status: RequestStatus;
  preview: PlanPreview & { tradesDisabled?: boolean };
  expiresAt: Date | null;
  cancelledAt: Date | null;
  issuedCount: number;
  issuedCents: number;
  rejectedCount: number;
  pendingCount: number;
  cancelledCount: number;
  createdAt: Date;
  finishedAt: Date | null;
}

export interface NoteToSave {
  id: string;
  position: number;
  serviceCode: string;
  amountCents: number;
  operations: number;
  companyCents: Record<NoteCompany, number>;
  companyOperations: Record<NoteCompany, number>;
  takerDocumentEncrypted: string | null;
  takerNameEncrypted: string | null;
  items: Array<{
    company: NoteCompany;
    itemId: string;
    feeCents: number;
    occurredAt: string;
  }>;
}

export interface StoredNote {
  id: string;
  requestId: string;
  environment: NfseEnvironment;
  serie: number;
  month: string;
  serviceCode: string;
  status: string;
  amountCents: number;
  operations: number;
  companyCents: Record<NoteCompany, number>;
  companyOperations: Record<NoteCompany, number>;
  takerDocumentEncrypted: string | null;
  takerNameEncrypted: string | null;
  dpsNumber: number | null;
  dpsId: string | null;
  claimsStatus: string | null;
}

export interface IssuedNote extends StoredNote {
  accessKey: string;
  nfseNumber: string;
  issuedAt: Date;
  xmlEncrypted: string;
  pdfEncrypted: string | null;
  recordAttempts: number;
}

export interface NoteListRow extends StoredNote {
  accessKey: string | null;
  nfseNumber: string | null;
  issuedAt: Date | null;
  hasPdf: boolean;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  recordStatus: string | null;
  createdAt: Date;
}

const T = {
  requests: 'eclipses_accounting_requests',
  notes: 'eclipses_accounting_notes',
  items: 'eclipses_accounting_note_items',
  counters: 'eclipses_accounting_dps_counters',
};

const OPEN_NOTE = `('PLANNED', 'PENDING', 'SUBMITTING', 'AMBIGUOUS')`;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ${T.requests} (
     id uuid PRIMARY KEY,
     workspace_id varchar NOT NULL,
     month text NOT NULL,
     environment text NOT NULL,
     serie integer NOT NULL,
     status text NOT NULL,
     preview jsonb NOT NULL,
     created_by varchar NOT NULL,
     confirmed_by varchar,
     confirmed_at timestamptz,
     cancelled_by varchar,
     cancelled_at timestamptz,
     expires_at timestamptz,
     issued_count integer NOT NULL DEFAULT 0,
     issued_cents bigint NOT NULL DEFAULT 0,
     rejected_count integer NOT NULL DEFAULT 0,
     pending_count integer NOT NULL DEFAULT 0,
     cancelled_count integer NOT NULL DEFAULT 0,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now(),
     finished_at timestamptz
   )`,
  // um pedido ativo por vez (prévia aguardando ou emitindo)
  `CREATE UNIQUE INDEX IF NOT EXISTS eclipses_accounting_requests_one_active
     ON ${T.requests} ((true)) WHERE status IN ('AWAITING_CONFIRMATION', 'RUNNING')`,
  `CREATE TABLE IF NOT EXISTS ${T.notes} (
     id uuid PRIMARY KEY,
     request_id uuid NOT NULL REFERENCES ${T.requests}(id),
     position integer NOT NULL,
     environment text NOT NULL,
     serie integer NOT NULL,
     month text NOT NULL,
     service_code text NOT NULL,
     status text NOT NULL,
     amount_cents bigint NOT NULL,
     operations integer NOT NULL,
     company_cents jsonb NOT NULL,
     company_operations jsonb NOT NULL,
     taker_document_encrypted text,
     taker_name_encrypted text,
     dps_number bigint,
     dps_id text,
     access_key text UNIQUE,
     nfse_number text,
     issued_at timestamptz,
     xml_encrypted text,
     pdf_encrypted text,
     attempts integer NOT NULL DEFAULT 0,
     last_error_code text,
     last_error_message text,
     claims_status text,
     record_status text,
     record_attempts integer NOT NULL DEFAULT 0,
     record_next_at timestamptz,
     record_error text,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS eclipses_accounting_notes_dps
     ON ${T.notes} (environment, serie, dps_number) WHERE dps_number IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS eclipses_accounting_notes_request
     ON ${T.notes} (request_id, position)`,
  `CREATE INDEX IF NOT EXISTS eclipses_accounting_notes_month
     ON ${T.notes} (environment, month, status)`,
  `CREATE TABLE IF NOT EXISTS ${T.items} (
     note_id uuid NOT NULL REFERENCES ${T.notes}(id) ON DELETE CASCADE,
     company text NOT NULL,
     item_id text NOT NULL,
     environment text NOT NULL,
     fee_cents bigint NOT NULL,
     occurred_at timestamptz,
     released boolean NOT NULL DEFAULT false,
     recorded_at timestamptz,
     PRIMARY KEY (note_id, company, item_id)
   )`,
  // um item só pode estar numa nota viva (não liberada) por ambiente
  `CREATE UNIQUE INDEX IF NOT EXISTS eclipses_accounting_note_items_live
     ON ${T.items} (environment, company, item_id) WHERE NOT released`,
  `CREATE TABLE IF NOT EXISTS ${T.counters} (
     environment text NOT NULL,
     serie integer NOT NULL,
     next_number bigint NOT NULL,
     seeded_from text,
     updated_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (environment, serie)
   )`,
];

type NoteRow = {
  id: string;
  request_id: string;
  environment: NfseEnvironment;
  serie: number;
  month: string;
  service_code: string;
  status: string;
  amount_cents: string;
  operations: number;
  company_cents: Record<NoteCompany, number>;
  company_operations: Record<NoteCompany, number>;
  taker_document_encrypted: string | null;
  taker_name_encrypted: string | null;
  dps_number: string | null;
  dps_id: string | null;
  claims_status: string | null;
};

const NOTE_COLUMNS = `id::text, request_id::text, environment, serie, month, service_code,
  status, amount_cents::text, operations, company_cents, company_operations,
  taker_document_encrypted, taker_name_encrypted, dps_number::text, dps_id, claims_status`;

function mapNote(row: NoteRow): StoredNote {
  return {
    id: row.id,
    requestId: row.request_id,
    environment: row.environment,
    serie: Number(row.serie),
    month: row.month,
    serviceCode: row.service_code,
    status: row.status,
    amountCents: Number(row.amount_cents),
    operations: Number(row.operations),
    companyCents: row.company_cents,
    companyOperations: row.company_operations,
    takerDocumentEncrypted: row.taker_document_encrypted,
    takerNameEncrypted: row.taker_name_encrypted,
    dpsNumber: row.dps_number === null ? null : Number(row.dps_number),
    dpsId: row.dps_id,
    claimsStatus: row.claims_status,
  };
}

type RequestRow = {
  id: string;
  workspace_id: string;
  month: string;
  environment: NfseEnvironment;
  serie: number;
  status: RequestStatus;
  preview: IssueRequest['preview'];
  expires_at: Date | null;
  cancelled_at: Date | null;
  issued_count: number;
  issued_cents: string;
  rejected_count: number;
  pending_count: number;
  cancelled_count: number;
  created_at: Date;
  finished_at: Date | null;
};

const REQUEST_COLUMNS = `id::text, workspace_id, month, environment, serie, status, preview,
  expires_at, cancelled_at, issued_count, issued_cents::text, rejected_count, pending_count,
  cancelled_count, created_at, finished_at`;

function mapRequest(row: RequestRow): IssueRequest {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    month: row.month,
    environment: row.environment,
    serie: Number(row.serie),
    status: row.status,
    preview: row.preview,
    expiresAt: row.expires_at,
    cancelledAt: row.cancelled_at,
    issuedCount: Number(row.issued_count),
    issuedCents: Number(row.issued_cents),
    rejectedCount: Number(row.rejected_count),
    pendingCount: Number(row.pending_count),
    cancelledCount: Number(row.cancelled_count),
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

@Injectable()
export class EclipsesAccountingStore {
  private readonly logger = new Logger(EclipsesAccountingStore.name);
  private ready: Promise<void> | null = null;

  constructor(private readonly db: PrismaClient) {}

  /** Cria as tabelas uma vez por processo (idempotente). */
  ensureSchema(): Promise<void> {
    this.ready ??= (async () => {
      for (const statement of SCHEMA)
        await this.db.$executeRawUnsafe(statement);
    })().catch(error => {
      this.ready = null;
      this.logger.error('eclipses accounting schema failed', error);
      throw error;
    });
    return this.ready;
  }

  private async tx<R>(fn: (tx: Tx) => Promise<R>): Promise<R> {
    await this.ensureSchema();
    return this.db.$transaction(tx => fn(tx), { timeout: 20_000 });
  }

  private async query<R>(sql: string, ...params: unknown[]): Promise<R[]> {
    await this.ensureSchema();
    return this.db.$queryRawUnsafe<R[]>(sql, ...params);
  }

  private async execute(sql: string, ...params: unknown[]): Promise<number> {
    await this.ensureSchema();
    return this.db.$executeRawUnsafe(sql, ...params);
  }

  // ---------------------------------------------------------------- pedidos

  async activeRequest(): Promise<IssueRequest | null> {
    const rows = await this.query<RequestRow>(
      `SELECT ${REQUEST_COLUMNS} FROM ${T.requests}
        WHERE status IN ('AWAITING_CONFIRMATION', 'RUNNING') LIMIT 1`
    );
    return rows[0] ? mapRequest(rows[0]) : null;
  }

  async request(id: string): Promise<IssueRequest | null> {
    const rows = await this.query<RequestRow>(
      `SELECT ${REQUEST_COLUMNS} FROM ${T.requests} WHERE id = $1::uuid`,
      id
    );
    return rows[0] ? mapRequest(rows[0]) : null;
  }

  async lastRequest(): Promise<IssueRequest | null> {
    const rows = await this.query<RequestRow>(
      `SELECT ${REQUEST_COLUMNS} FROM ${T.requests}
        ORDER BY (status IN ('AWAITING_CONFIRMATION', 'RUNNING')) DESC, created_at DESC
        LIMIT 1`
    );
    return rows[0] ? mapRequest(rows[0]) : null;
  }

  /** Itens (entre `itemIds`) já numa nota viva deste emissor no ambiente. */
  async linkedItems(
    environment: NfseEnvironment,
    company: NoteCompany,
    itemIds: readonly string[]
  ): Promise<Set<string>> {
    if (itemIds.length === 0) return new Set();
    const rows = await this.query<{ item_id: string }>(
      `SELECT item_id FROM ${T.items}
        WHERE environment = $1 AND company = $2 AND item_id = ANY($3::text[]) AND NOT released`,
      environment,
      company,
      [...itemIds]
    );
    return new Set(rows.map(row => row.item_id));
  }

  /**
   * Grava a prévia: o pedido e as notas `PLANNED` com os itens (o índice único dos itens vivos
   * impede o mesmo item em duas notas). Sem notas, o pedido nasce `NOTHING_TO_ISSUE`.
   */
  async createRequest(input: {
    id: string;
    workspaceId: string;
    month: string;
    environment: NfseEnvironment;
    serie: number;
    preview: IssueRequest['preview'];
    createdBy: string;
    expiresAt: Date;
    notes: NoteToSave[];
  }): Promise<void> {
    await this.tx(async tx => {
      const empty = input.notes.length === 0;
      await tx.$executeRawUnsafe(
        `INSERT INTO ${T.requests}
           (id, workspace_id, month, environment, serie, status, preview, created_by, expires_at,
            pending_count, finished_at)
         VALUES ($1::uuid, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10,
                 CASE WHEN $6 = 'NOTHING_TO_ISSUE' THEN now() END)`,
        input.id,
        input.workspaceId,
        input.month,
        input.environment,
        input.serie,
        empty ? 'NOTHING_TO_ISSUE' : 'AWAITING_CONFIRMATION',
        JSON.stringify(input.preview),
        input.createdBy,
        input.expiresAt,
        input.notes.length
      );
      for (const note of input.notes) {
        await tx.$executeRawUnsafe(
          `INSERT INTO ${T.notes}
             (id, request_id, position, environment, serie, month, service_code, status,
              amount_cents, operations, company_cents, company_operations,
              taker_document_encrypted, taker_name_encrypted)
           VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, 'PLANNED', $8, $9, $10::jsonb,
                   $11::jsonb, $12, $13)`,
          note.id,
          input.id,
          note.position,
          input.environment,
          input.serie,
          input.month,
          note.serviceCode,
          note.amountCents,
          note.operations,
          JSON.stringify(note.companyCents),
          JSON.stringify(note.companyOperations),
          note.takerDocumentEncrypted,
          note.takerNameEncrypted
        );
        for (const company of NOTE_COMPANIES) {
          const items = note.items.filter(item => item.company === company);
          if (items.length === 0) continue;
          await tx.$executeRawUnsafe(
            `INSERT INTO ${T.items} (note_id, company, item_id, environment, fee_cents, occurred_at)
             SELECT $1::uuid, $2, item.id, $3, item.fee::bigint, item.at::timestamptz
               FROM unnest($4::text[], $5::text[], $6::text[]) AS item(id, fee, at)`,
            note.id,
            company,
            input.environment,
            items.map(item => item.itemId),
            // texto e cast no SQL: arrays de número/data do driver variam de tipo
            items.map(item => String(item.feeCents)),
            items.map(item => {
              const at = new Date(item.occurredAt);
              return Number.isNaN(at.getTime()) ? null : at.toISOString();
            })
          );
        }
      }
    });
  }

  /** Notas planejadas ou nunca enviadas saem do pedido e liberam os itens. */
  private async releaseUnsent(tx: Tx, requestId: string): Promise<number> {
    const rows = await tx.$queryRawUnsafe<{ id: string }[]>(
      `UPDATE ${T.notes}
          SET status = 'CANCELLED', updated_at = now(),
              claims_status = CASE WHEN claims_status = 'HELD' THEN 'RELEASE_PENDING'
                                   ELSE claims_status END
        WHERE request_id = $1::uuid AND status IN ('PLANNED', 'PENDING')
        RETURNING id::text`,
      requestId
    );
    if (rows.length > 0) {
      await tx.$executeRawUnsafe(
        `UPDATE ${T.items} SET released = TRUE
          WHERE note_id = ANY($1::uuid[]) AND NOT released`,
        rows.map(row => row.id)
      );
    }
    return rows.length;
  }

  async confirm(
    requestId: string,
    actorId: string,
    now: Date
  ): Promise<'confirmed' | 'expired' | 'invalid'> {
    return this.tx(async tx => {
      const found = await tx.$queryRawUnsafe<
        { status: RequestStatus; expires_at: Date | null }[]
      >(
        `SELECT status, expires_at FROM ${T.requests} WHERE id = $1::uuid FOR UPDATE`,
        requestId
      );
      const request = found[0];
      if (!request || request.status !== 'AWAITING_CONFIRMATION')
        return 'invalid';
      if (request.expires_at && request.expires_at < now) return 'expired';
      await tx.$executeRawUnsafe(
        `UPDATE ${T.notes} SET status = 'PENDING', updated_at = now()
          WHERE request_id = $1::uuid AND status = 'PLANNED'`,
        requestId
      );
      await tx.$executeRawUnsafe(
        `UPDATE ${T.requests}
            SET status = 'RUNNING', confirmed_by = $2, confirmed_at = now(), updated_at = now()
          WHERE id = $1::uuid`,
        requestId,
        actorId
      );
      return 'confirmed';
    });
  }

  /**
   * Antes da confirmação, o pedido termina na hora; emitindo, as notas em envio ou em conferência
   * seguem até o fim e o pedido fecha em `refreshProgress`.
   */
  async cancel(
    requestId: string,
    actorId: string
  ): Promise<'cancelled' | 'stopping' | 'invalid'> {
    return this.tx(async tx => {
      const found = await tx.$queryRawUnsafe<{ status: RequestStatus }[]>(
        `SELECT status FROM ${T.requests} WHERE id = $1::uuid FOR UPDATE`,
        requestId
      );
      const status = found[0]?.status;
      if (status === 'AWAITING_CONFIRMATION') {
        const cancelled = await this.releaseUnsent(tx, requestId);
        await tx.$executeRawUnsafe(
          `UPDATE ${T.requests}
              SET status = 'CANCELLED', cancelled_by = $2, cancelled_at = now(),
                  cancelled_count = $3, pending_count = 0, updated_at = now(), finished_at = now()
            WHERE id = $1::uuid`,
          requestId,
          actorId,
          cancelled
        );
        return 'cancelled';
      }
      if (status !== 'RUNNING') return 'invalid';
      const cancelled = await this.releaseUnsent(tx, requestId);
      await tx.$executeRawUnsafe(
        `UPDATE ${T.requests}
            SET cancelled_by = COALESCE(cancelled_by, $2),
                cancelled_at = COALESCE(cancelled_at, now()),
                cancelled_count = cancelled_count + $3, updated_at = now()
          WHERE id = $1::uuid`,
        requestId,
        actorId,
        cancelled
      );
      return 'stopping';
    });
  }

  /** Prévia sem confirmação no prazo: os itens voltam a ficar livres. */
  async expire(now: Date): Promise<void> {
    const rows = await this.query<{ id: string }>(
      `SELECT id::text FROM ${T.requests}
        WHERE status = 'AWAITING_CONFIRMATION' AND expires_at < $1`,
      now
    );
    for (const row of rows) {
      await this.tx(async tx => {
        const cancelled = await this.releaseUnsent(tx, row.id);
        await tx.$executeRawUnsafe(
          `UPDATE ${T.requests}
              SET status = 'EXPIRED', cancelled_count = $2, pending_count = 0,
                  updated_at = now(), finished_at = now()
            WHERE id = $1::uuid AND status = 'AWAITING_CONFIRMATION'`,
          row.id,
          cancelled
        );
      });
    }
  }

  /** Recalcula emitidas, recusadas e pendentes e fecha o pedido quando nada falta. */
  async refreshProgress(requestId: string): Promise<RequestStatus | null> {
    return this.tx(async tx => {
      const found = await tx.$queryRawUnsafe<
        { status: RequestStatus; cancelled_at: Date | null }[]
      >(
        `SELECT status, cancelled_at FROM ${T.requests} WHERE id = $1::uuid FOR UPDATE`,
        requestId
      );
      const request = found[0];
      if (!request || request.status !== 'RUNNING')
        return request?.status ?? null;
      // cancelado: nota que voltou para PENDING depois da conferência também não sai mais
      let cancelledNow = 0;
      if (request.cancelled_at)
        cancelledNow = await this.releaseUnsent(tx, requestId);
      const counts = await tx.$queryRawUnsafe<
        {
          issued: number;
          issued_cents: string;
          rejected: number;
          pending: number;
        }[]
      >(
        `SELECT COUNT(*) FILTER (WHERE status = 'ISSUED')::int AS issued,
                COALESCE(SUM(amount_cents) FILTER (WHERE status = 'ISSUED'), 0)::text
                  AS issued_cents,
                COUNT(*) FILTER (WHERE status = 'FAILED')::int AS rejected,
                COUNT(*) FILTER (WHERE status IN ${OPEN_NOTE})::int AS pending
           FROM ${T.notes} WHERE request_id = $1::uuid`,
        requestId
      );
      const row = counts[0] ?? {
        issued: 0,
        issued_cents: '0',
        rejected: 0,
        pending: 0,
      };
      const pending = Number(row.pending);
      const status: RequestStatus =
        pending === 0
          ? request.cancelled_at
            ? 'CANCELLED'
            : 'COMPLETED'
          : 'RUNNING';
      await tx.$executeRawUnsafe(
        `UPDATE ${T.requests}
            SET issued_count = $2, issued_cents = $3, rejected_count = $4, pending_count = $5,
                cancelled_count = cancelled_count + $7,
                status = $6, updated_at = now(),
                finished_at = CASE WHEN $6 = 'RUNNING' THEN NULL ELSE now() END
          WHERE id = $1::uuid`,
        requestId,
        Number(row.issued),
        Number(row.issued_cents),
        Number(row.rejected),
        pending,
        status,
        cancelledNow
      );
      return status;
    });
  }

  // ------------------------------------------------------------------ notas

  /** Envio interrompido (queda do servidor) vira incerto e é conferido pela DPS antes de reenviar. */
  async recoverStaleNotes(requestId: string): Promise<void> {
    await this.execute(
      `UPDATE ${T.notes}
          SET status = 'AMBIGUOUS', last_error_code = 'INTERRUPTED', updated_at = now()
        WHERE request_id = $1::uuid AND status = 'SUBMITTING'
          AND updated_at < now() - interval '5 minutes'`,
      requestId
    );
  }

  async listAmbiguousNotes(requestId: string): Promise<StoredNote[]> {
    const rows = await this.query<NoteRow>(
      `SELECT ${NOTE_COLUMNS} FROM ${T.notes}
        WHERE request_id = $1::uuid AND status = 'AMBIGUOUS' ORDER BY position`,
      requestId
    );
    return rows.map(mapNote);
  }

  async nextPendingNote(requestId: string): Promise<StoredNote | null> {
    const rows = await this.query<NoteRow>(
      `SELECT ${NOTE_COLUMNS} FROM ${T.notes}
        WHERE request_id = $1::uuid AND status = 'PENDING' ORDER BY position LIMIT 1`,
      requestId
    );
    return rows[0] ? mapNote(rows[0]) : null;
  }

  async hasCounter(environment: NfseEnvironment, serie: number) {
    const rows = await this.query<{ n: number }>(
      `SELECT 1 AS n FROM ${T.counters} WHERE environment = $1 AND serie = $2`,
      environment,
      serie
    );
    return rows.length > 0;
  }

  /** Piso da numeração na virada (vindo da MM ou do piso manual); nunca abaixa um contador. */
  async seedCounter(
    environment: NfseEnvironment,
    serie: number,
    nextNumber: number,
    source: string
  ): Promise<void> {
    await this.execute(
      `INSERT INTO ${T.counters} (environment, serie, next_number, seeded_from)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (environment, serie) DO NOTHING`,
      environment,
      serie,
      Math.max(nextNumber, dpsNumberFloor(environment, serie)),
      source
    );
  }

  /**
   * Reserva a próxima nota pendente e grava `SUBMITTING` antes do POST. Sem número, reserva o
   * próximo da série sob lock (nunca reutilizado: o maior entre o contador, o piso da série e o
   * seguinte a qualquer DPS já gravada); com número (conferida pela DPS e confirmada sem nota),
   * reenvia o mesmo.
   */
  async claimNote(input: {
    noteId: string;
    firstNumber: number;
    dpsId: (serie: number, number: number) => string;
  }): Promise<StoredNote | null> {
    return this.tx(async tx => {
      const found = await tx.$queryRawUnsafe<
        {
          id: string;
          environment: NfseEnvironment;
          serie: number;
          dps_number: string | null;
        }[]
      >(
        `SELECT id::text, environment, serie, dps_number::text FROM ${T.notes}
          WHERE id = $1::uuid AND status = 'PENDING'
          FOR UPDATE SKIP LOCKED`,
        input.noteId
      );
      const note = found[0];
      if (!note) return null;
      if (note.dps_number === null) {
        const floor = Math.max(
          input.firstNumber,
          dpsNumberFloor(note.environment, note.serie)
        );
        const counter = await tx.$queryRawUnsafe<{ next_number: string }[]>(
          `SELECT next_number::text FROM ${T.counters}
            WHERE environment = $1 AND serie = $2 FOR UPDATE`,
          note.environment,
          note.serie
        );
        if (!counter[0]) return null;
        const used = await tx.$queryRawUnsafe<{ next_number: string }[]>(
          `SELECT (COALESCE(MAX(dps_number), 0) + 1)::text AS next_number FROM ${T.notes}
            WHERE environment = $1 AND serie = $2`,
          note.environment,
          note.serie
        );
        const number = Math.max(
          Number(counter[0].next_number),
          floor,
          Number(used[0]?.next_number ?? 1)
        );
        await tx.$executeRawUnsafe(
          `UPDATE ${T.notes} SET dps_number = $2, dps_id = $3 WHERE id = $1::uuid`,
          note.id,
          number,
          input.dpsId(Number(note.serie), number)
        );
        await tx.$executeRawUnsafe(
          `UPDATE ${T.counters} SET next_number = GREATEST(next_number, $3), updated_at = now()
            WHERE environment = $1 AND serie = $2`,
          note.environment,
          note.serie,
          number + 1
        );
      }
      const claimed = await tx.$queryRawUnsafe<NoteRow[]>(
        `UPDATE ${T.notes}
            SET status = 'SUBMITTING', attempts = attempts + 1, updated_at = now()
          WHERE id = $1::uuid
        RETURNING ${NOTE_COLUMNS}`,
        note.id
      );
      return claimed[0] ? mapNote(claimed[0]) : null;
    });
  }

  /** Nunca enviada: volta para a fila; `burnNumber` larga o número já usado fora do emissor. */
  async noteBackToPending(noteId: string, code: string, burnNumber: boolean) {
    await this.execute(
      `UPDATE ${T.notes}
          SET status = 'PENDING', last_error_code = $2, updated_at = now(),
              dps_number = CASE WHEN $3 THEN NULL ELSE dps_number END,
              dps_id = CASE WHEN $3 THEN NULL ELSE dps_id END
        WHERE id = $1::uuid AND status IN ('SUBMITTING', 'AMBIGUOUS')`,
      noteId,
      code.slice(0, 120),
      burnNumber
    );
  }

  async noteAmbiguous(noteId: string, code: string) {
    await this.execute(
      `UPDATE ${T.notes} SET status = 'AMBIGUOUS', last_error_code = $2, updated_at = now()
        WHERE id = $1::uuid AND status IN ('SUBMITTING', 'AMBIGUOUS')`,
      noteId,
      code.slice(0, 120)
    );
  }

  /**
   * Recusa definitiva: o número não é reutilizado, os itens ficam livres para outro pedido e as
   * reservas nas empresas entram na fila de liberação.
   */
  async noteFailed(noteId: string, code: string, message: string) {
    await this.tx(async tx => {
      const failed = await tx.$executeRawUnsafe(
        `UPDATE ${T.notes}
            SET status = 'FAILED', last_error_code = $2, last_error_message = $3,
                updated_at = now(),
                claims_status = CASE WHEN claims_status IN ('HELD', 'CLAIMING')
                                     THEN 'RELEASE_PENDING' ELSE claims_status END
          WHERE id = $1::uuid AND status IN ('PENDING', 'SUBMITTING', 'AMBIGUOUS')`,
        noteId,
        code.slice(0, 120),
        message.slice(0, 500)
      );
      if (failed > 0) {
        await tx.$executeRawUnsafe(
          `UPDATE ${T.items} SET released = TRUE WHERE note_id = $1::uuid AND NOT released`,
          noteId
        );
      }
    });
  }

  /** Marca que as reservas da nota podem existir nas empresas (antes de chamar `claims`). */
  async setClaimsStatus(noteId: string, status: 'CLAIMING' | 'HELD') {
    await this.execute(
      `UPDATE ${T.notes} SET claims_status = $2, updated_at = now() WHERE id = $1::uuid`,
      noteId,
      status
    );
  }

  async noteItems(
    noteId: string
  ): Promise<
    Array<{ company: NoteCompany; itemId: string; recorded: boolean }>
  > {
    const rows = await this.query<{
      company: NoteCompany;
      item_id: string;
      recorded: boolean;
    }>(
      `SELECT company, item_id, recorded_at IS NOT NULL AS recorded FROM ${T.items}
        WHERE note_id = $1::uuid ORDER BY company, item_id`,
      noteId
    );
    return rows.map(row => ({
      company: row.company,
      itemId: row.item_id,
      recorded: row.recorded,
    }));
  }

  /** Nota autorizada: guarda XML e PDF e entra na fila de registro nas empresas. */
  async noteIssued(
    noteId: string,
    data: {
      accessKey: string;
      nfseNumber: string;
      issuedAt: Date;
      xmlEncrypted: string;
      pdfEncrypted: string | null;
    }
  ): Promise<boolean> {
    const updated = await this.execute(
      `UPDATE ${T.notes}
          SET status = 'ISSUED', access_key = $2, nfse_number = $3, issued_at = $4,
              xml_encrypted = $5, pdf_encrypted = $6, last_error_code = NULL,
              last_error_message = NULL, record_status = 'PENDING', record_next_at = NULL,
              updated_at = now()
        WHERE id = $1::uuid AND status IN ('PENDING', 'SUBMITTING', 'AMBIGUOUS')`,
      noteId,
      data.accessKey,
      data.nfseNumber,
      data.issuedAt,
      data.xmlEncrypted,
      data.pdfEncrypted
    );
    return updated > 0;
  }

  // ------------------------------------------- registro e liberação nas empresas

  private readonly issuedColumns = `${NOTE_COLUMNS}, access_key, nfse_number, issued_at, xml_encrypted,
    pdf_encrypted, record_attempts`;

  private mapIssued(
    row: NoteRow & {
      access_key: string;
      nfse_number: string;
      issued_at: Date;
      xml_encrypted: string;
      pdf_encrypted: string | null;
      record_attempts: number;
    }
  ): IssuedNote {
    return {
      ...mapNote(row),
      accessKey: row.access_key,
      nfseNumber: row.nfse_number,
      issuedAt: row.issued_at,
      xmlEncrypted: row.xml_encrypted,
      pdfEncrypted: row.pdf_encrypted,
      recordAttempts: Number(row.record_attempts),
    };
  }

  async listRecordDue(now: Date, limit: number): Promise<IssuedNote[]> {
    const rows = await this.query<
      Parameters<EclipsesAccountingStore['mapIssued']>[0]
    >(
      `SELECT ${this.issuedColumns} FROM ${T.notes}
        WHERE status = 'ISSUED' AND record_status = 'PENDING'
          AND (record_next_at IS NULL OR record_next_at <= $1)
        ORDER BY record_next_at NULLS FIRST, issued_at
        LIMIT $2`,
      now,
      limit
    );
    return rows.map(row => this.mapIssued(row));
  }

  async itemsRecorded(noteId: string, company: NoteCompany) {
    await this.execute(
      `UPDATE ${T.items} SET recorded_at = now()
        WHERE note_id = $1::uuid AND company = $2 AND recorded_at IS NULL`,
      noteId,
      company
    );
  }

  async recordResult(
    noteId: string,
    update:
      | { status: 'DONE' }
      | { status: 'FAILED'; error: string }
      | { status: 'PENDING'; error: string; nextAt: Date }
  ) {
    await this.execute(
      `UPDATE ${T.notes}
          SET record_status = $2, record_attempts = record_attempts + 1,
              record_error = $3, record_next_at = $4, updated_at = now()
        WHERE id = $1::uuid AND record_status = 'PENDING'`,
      noteId,
      update.status,
      'error' in update ? update.error.slice(0, 300) : null,
      update.status === 'PENDING' ? update.nextAt : null
    );
  }

  async listReleaseDue(limit: number): Promise<StoredNote[]> {
    const rows = await this.query<NoteRow>(
      `SELECT ${NOTE_COLUMNS} FROM ${T.notes}
        WHERE claims_status = 'RELEASE_PENDING'
          AND status IN ('FAILED', 'CANCELLED')
        ORDER BY updated_at LIMIT $1`,
      limit
    );
    return rows.map(mapNote);
  }

  async releaseDone(noteId: string) {
    await this.execute(
      `UPDATE ${T.notes} SET claims_status = 'RELEASED', updated_at = now()
        WHERE id = $1::uuid AND claims_status = 'RELEASE_PENDING'`,
      noteId
    );
  }

  /** Empresas com itens na nota (liberados ou não: a reserva é por nota). */
  async noteCompanies(noteId: string): Promise<NoteCompany[]> {
    const rows = await this.query<{ company: NoteCompany }>(
      `SELECT DISTINCT company FROM ${T.items} WHERE note_id = $1::uuid`,
      noteId
    );
    return rows.map(row => row.company);
  }

  // ----------------------------------------------------------------- listas

  async listNotes(input: {
    environment?: NfseEnvironment;
    month?: string;
    status?: string;
    limit: number;
    offset: number;
  }): Promise<{ rows: NoteListRow[]; total: number }> {
    // prévias que expiraram ou foram canceladas antes de confirmar não entram na lista
    const where: string[] = input.status
      ? []
      : [`status <> 'PLANNED'`, `NOT (status = 'CANCELLED' AND attempts = 0)`];
    const params: unknown[] = [];
    if (input.environment) {
      params.push(input.environment);
      where.push(`environment = $${params.length}`);
    }
    if (input.month) {
      params.push(input.month);
      where.push(`month = $${params.length}`);
    }
    if (input.status) {
      params.push(input.status);
      where.push(`status = $${params.length}`);
    }
    const clause = where.length ? where.join(' AND ') : 'TRUE';
    const total = await this.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM ${T.notes} WHERE ${clause}`,
      ...params
    );
    const rows = await this.query<
      NoteRow & {
        access_key: string | null;
        nfse_number: string | null;
        issued_at: Date | null;
        has_pdf: boolean;
        last_error_code: string | null;
        last_error_message: string | null;
        record_status: string | null;
        created_at: Date;
      }
    >(
      `SELECT ${NOTE_COLUMNS}, access_key, nfse_number, issued_at,
              pdf_encrypted IS NOT NULL AS has_pdf, last_error_code, last_error_message,
              record_status, created_at
         FROM ${T.notes} WHERE ${clause}
        ORDER BY month DESC, COALESCE(issued_at, created_at) DESC, position
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      ...params,
      input.limit,
      input.offset
    );
    return {
      total: Number(total[0]?.n ?? 0),
      rows: rows.map(row => ({
        ...mapNote(row),
        accessKey: row.access_key,
        nfseNumber: row.nfse_number,
        issuedAt: row.issued_at,
        hasPdf: row.has_pdf,
        lastErrorCode: row.last_error_code,
        lastErrorMessage: row.last_error_message,
        recordStatus: row.record_status,
        createdAt: row.created_at,
      })),
    };
  }

  async issuedNote(noteId: string): Promise<IssuedNote | null> {
    const rows = await this.query<
      Parameters<EclipsesAccountingStore['mapIssued']>[0]
    >(
      `SELECT ${this.issuedColumns} FROM ${T.notes}
        WHERE id = $1::uuid AND status = 'ISSUED'`,
      noteId
    );
    return rows[0] ? this.mapIssued(rows[0]) : null;
  }

  async issuedNotesOfMonth(
    environment: NfseEnvironment,
    month: string
  ): Promise<IssuedNote[]> {
    const rows = await this.query<
      Parameters<EclipsesAccountingStore['mapIssued']>[0]
    >(
      `SELECT ${this.issuedColumns} FROM ${T.notes}
        WHERE environment = $1 AND month = $2 AND status = 'ISSUED'
        ORDER BY dps_number`,
      environment,
      month
    );
    return rows.map(row => this.mapIssued(row));
  }
}
