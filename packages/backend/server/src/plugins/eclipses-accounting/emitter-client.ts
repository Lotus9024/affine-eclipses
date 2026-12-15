/**
 * EclipSes: cliente das rotas `/internal/emitter/v1/*` de cada empresa (MM, Pay, TradeS, RoViolet),
 * com a assinatura HMAC do contrato (docs/eclipses/contabilidade-geral.md):
 *
 *   hex(HMAC-SHA256(segredo, METHOD \n PATH_COM_QUERY \n TIMESTAMP \n NONCE \n sha256hex(CORPO)))
 *
 * O corpo assinado é exatamente a string enviada (vazia em GET). Valores sempre em centavos.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';

import type { Company } from './plan';

export const EMITTER_PREFIX = '/internal/emitter/v1';
const DEFAULT_TIMEOUT_MS = 20_000;

export function sha256Hex(body: string | Buffer): string {
  return createHash('sha256').update(body).digest('hex');
}

export function emitterSignature(input: {
  secret: string;
  method: string;
  pathWithQuery: string;
  timestamp: string;
  nonce: string;
  body: string;
}): string {
  const payload = [
    input.method.toUpperCase(),
    input.pathWithQuery,
    input.timestamp,
    input.nonce,
    sha256Hex(input.body),
  ].join('\n');
  return createHmac('sha256', input.secret).update(payload).digest('hex');
}

/** Nonce de uso único: `[A-Za-z0-9_-]{32}`. */
export function emitterNonce(): string {
  return randomBytes(24).toString('base64url');
}

/** Cabeçalhos assinados para um pedido. `now` em ms (13 dígitos). */
export function signedHeaders(input: {
  secret: string;
  method: string;
  pathWithQuery: string;
  body: string;
  now?: number;
  nonce?: string;
}): Record<string, string> {
  const timestamp = String(input.now ?? Date.now());
  const nonce = input.nonce ?? emitterNonce();
  return {
    'x-emitter-timestamp': timestamp,
    'x-emitter-nonce': nonce,
    'x-emitter-signature': emitterSignature({
      secret: input.secret,
      method: input.method,
      pathWithQuery: input.pathWithQuery,
      timestamp,
      nonce,
      body: input.body,
    }),
  };
}

/** A empresa não respondeu como o contrato manda (rede, tempo, 4xx/5xx, JSON inválido). */
export class EmitterRequestError extends Error {
  constructor(
    readonly company: Company,
    readonly reason: string,
    readonly status?: number,
    readonly code?: string
  ) {
    super(
      `${company}: ${reason}${status ? ` (HTTP ${status})` : ''}${code ? ` ${code}` : ''}`
    );
    this.name = 'EmitterRequestError';
  }
}

export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  }
) => Promise<{ status: number; text(): Promise<string> }>;

export interface SummaryResponse {
  company: Company;
  asOf: string;
  abacate: { saldoCents: number; clientesCents: number; caixaCents: number };
  abacateRealBalanceCents: number | null;
}

export type TransactionKind =
  | 'TRADE'
  | 'DEPOSIT'
  | 'PAYOUT'
  | 'SUBSCRIPTION'
  | 'REFUND'
  | 'PARTNER_WITHDRAWAL'
  | 'EXPENSE'
  | 'OTHER';

export interface EmitterTransaction {
  id: string;
  company: Company;
  occurredAt: string;
  kind: TransactionKind;
  description: string;
  amountCents: number;
  feeCents: number;
  status: 'COMPLETED' | 'PENDING' | 'FAILED' | 'CANCELLED';
  counterparty: string | null;
  invoice: { accessKey: string; number: string } | null;
}

export interface TransactionsResponse {
  items: EmitterTransaction[];
  nextCursor: string | null;
}

export interface BillableResponse {
  company: Company;
  month: string;
  serviceCode: string;
  items: Array<{
    itemId: string;
    occurredAt: string;
    feeCents: number;
    groupKey: string;
    taker: { name: string; document: string; documentType: string } | null;
    invoiced: boolean;
  }>;
}

export interface DpsFloorsResponse {
  floors: Array<{ environment: string; serie: number; nextNumber: number }>;
}

export interface InvoiceRecord {
  noteId: string;
  environment: string;
  accessKey: string;
  number: string;
  dpsNumber: string;
  series: number;
  competence: string;
  issuedAt: string;
  amountCents: number;
  itemIds: string[];
  xmlBase64: string;
  pdfBase64: string | null;
}

const isInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value);

/** Cliente de uma empresa. */
export class EmitterClient {
  private readonly base: string;

  constructor(
    readonly company: Company,
    baseUrl: string,
    private readonly secret: string,
    private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike,
    private readonly timeoutMs = DEFAULT_TIMEOUT_MS
  ) {
    this.base = baseUrl.replace(/\/+$/, '');
  }

  async request<T>(
    method: 'GET' | 'POST',
    path: string,
    query?: Record<string, string | number | undefined | null>,
    payload?: unknown
  ): Promise<T> {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null && value !== '')
        search.set(key, String(value));
    }
    const qs = search.toString();
    const url = new URL(
      `${this.base}${EMITTER_PREFIX}${path}${qs ? `?${qs}` : ''}`
    );
    const body = payload === undefined ? '' : JSON.stringify(payload);
    const headers: Record<string, string> = {
      accept: 'application/json',
      ...signedHeaders({
        secret: this.secret,
        method,
        // o caminho exato que o servidor recebe, com a query
        pathWithQuery: `${url.pathname}${url.search}`,
        body,
      }),
    };
    if (payload !== undefined) headers['content-type'] = 'application/json';
    let response: { status: number; text(): Promise<string> };
    try {
      response = await this.fetchImpl(url.toString(), {
        method,
        headers,
        body: payload === undefined ? undefined : body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new EmitterRequestError(
        this.company,
        error instanceof Error && error.name === 'TimeoutError'
          ? 'tempo esgotado'
          : 'rede'
      );
    }
    const text = await response.text().catch(() => '');
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (response.status < 200 || response.status >= 300) {
      const code =
        json && typeof json === 'object' && 'error' in json
          ? String((json as { error: unknown }).error).slice(0, 60)
          : undefined;
      throw new EmitterRequestError(
        this.company,
        'resposta de erro',
        response.status,
        code
      );
    }
    if (json === null || typeof json !== 'object')
      throw new EmitterRequestError(
        this.company,
        'JSON inválido',
        response.status
      );
    return json as T;
  }

  async summary(): Promise<SummaryResponse> {
    const body = await this.request<SummaryResponse>('GET', '/summary');
    const a = body.abacate;
    if (
      !a ||
      !isInt(a.saldoCents) ||
      !isInt(a.clientesCents) ||
      !isInt(a.caixaCents) ||
      (body.abacateRealBalanceCents !== null &&
        body.abacateRealBalanceCents !== undefined &&
        !isInt(body.abacateRealBalanceCents))
    )
      throw new EmitterRequestError(this.company, 'resumo inválido');
    return {
      company: this.company,
      asOf: String(body.asOf ?? ''),
      abacate: {
        saldoCents: a.saldoCents,
        clientesCents: a.clientesCents,
        caixaCents: a.caixaCents,
      },
      abacateRealBalanceCents: body.abacateRealBalanceCents ?? null,
    };
  }

  async transactions(input: {
    from?: string;
    to?: string;
    limit: number;
    cursor?: string | null;
    kind?: string;
  }): Promise<TransactionsResponse> {
    const body = await this.request<TransactionsResponse>(
      'GET',
      '/transactions',
      {
        from: input.from,
        to: input.to,
        limit: input.limit,
        cursor: input.cursor ?? undefined,
        kind: input.kind,
      }
    );
    if (!Array.isArray(body.items))
      throw new EmitterRequestError(this.company, 'lista inválida');
    return {
      items: body.items
        .filter(
          item =>
            item &&
            typeof item.id === 'string' &&
            typeof item.occurredAt === 'string' &&
            isInt(item.amountCents)
        )
        .map(item => ({
          ...item,
          company: this.company,
          feeCents: isInt(item.feeCents) ? item.feeCents : 0,
          description: String(item.description ?? ''),
          counterparty: item.counterparty ?? null,
          invoice: item.invoice ?? null,
        })),
      nextCursor:
        typeof body.nextCursor === 'string' && body.nextCursor
          ? body.nextCursor
          : null,
    };
  }

  async billable(month: string): Promise<BillableResponse> {
    const body = await this.request<BillableResponse>('GET', '/billable', {
      month,
    });
    if (body.month !== month || !Array.isArray(body.items))
      throw new EmitterRequestError(this.company, 'faturáveis inválidos');
    for (const item of body.items) {
      if (
        !item ||
        typeof item.itemId !== 'string' ||
        !item.itemId ||
        typeof item.groupKey !== 'string' ||
        !item.groupKey ||
        !isInt(item.feeCents)
      )
        throw new EmitterRequestError(this.company, 'item faturável inválido');
    }
    return { ...body, company: this.company };
  }

  async dpsFloors(): Promise<DpsFloorsResponse> {
    const body = await this.request<DpsFloorsResponse>('GET', '/dps-floors');
    if (!Array.isArray(body.floors))
      throw new EmitterRequestError(this.company, 'pisos inválidos');
    return body;
  }

  async claim(input: {
    noteId: string;
    environment: string;
    itemIds: string[];
  }): Promise<{ claimed: string[]; conflicts: string[] }> {
    const body = await this.request<{ claimed: unknown; conflicts: unknown }>(
      'POST',
      '/claims',
      undefined,
      input
    );
    if (!Array.isArray(body.claimed) || !Array.isArray(body.conflicts))
      throw new EmitterRequestError(this.company, 'reserva inválida');
    return {
      claimed: body.claimed.map(String),
      conflicts: body.conflicts.map(String),
    };
  }

  async release(noteId: string): Promise<number> {
    const body = await this.request<{ released: unknown }>(
      'POST',
      '/claims/release',
      undefined,
      { noteId }
    );
    return Number(body.released) || 0;
  }

  async recordInvoice(
    input: InvoiceRecord
  ): Promise<{ recorded: boolean; created: boolean }> {
    const body = await this.request<{ recorded: unknown; created: unknown }>(
      'POST',
      '/invoices',
      undefined,
      input
    );
    if (body.recorded !== true)
      throw new EmitterRequestError(this.company, 'nota não registrada');
    return { recorded: true, created: body.created === true };
  }
}
