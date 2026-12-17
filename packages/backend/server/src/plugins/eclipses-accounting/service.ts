// EclipSes: painel da contabilidade geral — resumo das empresas, transações unificadas,
// prévia/confirmação da emissão e downloads das notas. As leituras das empresas (resumo, transações e
// retiradas) ficam em `panel.ts`.
import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { type EmitterClient, EmitterRequestError } from './emitter-client';
import { noteAad } from './field-crypto';
import { renderDanfse } from './nfse/danfse';
import {
  AccountingError,
  COMPANY_LABEL,
  readOverview,
  readTransactions,
  readWithdrawals,
} from './panel';
import {
  type BillableItem,
  type Company,
  isMonth,
  mergePreviews,
  monthStatus,
  type NoteCompany,
  planGrouped,
  type PlannedNote,
  uniqueItems,
  validTaker,
} from './plan';
import { EclipsesAccountingRuntime } from './runtime';
import {
  EclipsesAccountingStore,
  type IssuedNote,
  type IssueRequest,
} from './store';
import { renderWithdrawalsPdf } from './withdrawals-pdf';
import { EclipsesAccountingWorker } from './worker';
import { buildZip } from './zip';

const PREVIEW_TTL_MS = 15 * 60_000;

export { AccountingError };

function maskDocument(document: string): string {
  const digits = document.replace(/\D/g, '');
  if (digits.length === 11)
    return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
  if (digits.length === 14)
    return `**.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-**`;
  return '***';
}

@Injectable()
export class EclipsesAccountingService {
  private readonly logger = new Logger(EclipsesAccountingService.name);

  constructor(
    private readonly runtime: EclipsesAccountingRuntime,
    private readonly store: EclipsesAccountingStore,
    private readonly worker: EclipsesAccountingWorker
  ) {}

  private emitterInfo() {
    const state = this.runtime.emitter();
    if (!state.ok)
      return {
        configured: false as const,
        reason: state.reason,
        detail: state.detail ?? null,
        tradesEnabled: this.runtime.tradesEnabled,
      };
    const { settings, certificate } = state.emitter;
    return {
      configured: true as const,
      environment: settings.environment,
      serie: settings.serie,
      certificateNotAfter: certificate.notAfter.toISOString(),
      tradesEnabled: settings.tradesEnabled,
    };
  }

  async overview() {
    return {
      ...(await readOverview(this.runtime.clients())),
      emitter: this.emitterInfo(),
      asOf: new Date().toISOString(),
    };
  }

  async transactions(input: {
    companies: Company[];
    kind?: string;
    from?: string;
    to?: string;
    limit: number;
    cursor?: string;
  }) {
    return readTransactions(this.runtime.clients(), input);
  }

  private requestDto(request: IssueRequest | null) {
    if (!request) return null;
    return {
      id: request.id,
      month: request.month,
      environment: request.environment,
      serie: request.serie,
      status: request.status,
      preview: request.preview,
      expiresAt: request.expiresAt?.toISOString() ?? null,
      cancelled: !!request.cancelledAt,
      issuedCount: request.issuedCount,
      issuedCents: request.issuedCents,
      rejectedCount: request.rejectedCount,
      pendingCount: request.pendingCount,
      cancelledCount: request.cancelledCount,
      createdAt: request.createdAt.toISOString(),
      finishedAt: request.finishedAt?.toISOString() ?? null,
    };
  }

  async currentRequest() {
    await this.store.expire(new Date());
    return { request: this.requestDto(await this.store.lastRequest()) };
  }

  async requestStatus(id: string) {
    const request = await this.store.request(id);
    if (!request)
      throw new AccountingError('NOT_FOUND', 'Pedido não encontrado.', 404);
    return { request: this.requestDto(request) };
  }

  /** Itens faturáveis das empresas no mês, com o tomador validado e os já ligados marcados. */
  private async billable(
    month: string,
    companies: NoteCompany[],
    environment: IssueRequest['environment']
  ): Promise<BillableItem[]> {
    const clients = this.runtime.clients();
    const lists = await Promise.all(
      companies.map(async company => {
        const client: EmitterClient | null = clients[company];
        if (!client)
          throw new AccountingError(
            'COMPANY_NOT_CONFIGURED',
            `${COMPANY_LABEL[company]} sem URL ou segredo do emissor.`,
            503,
            { company }
          );
        try {
          const body = await client.billable(month);
          return body.items.map((item): BillableItem => ({
            company,
            itemId: item.itemId,
            occurredAt: item.occurredAt,
            feeCents: item.feeCents,
            groupKey: item.groupKey,
            taker: item.taker
              ? validTaker(item.taker.name, item.taker.document)
              : null,
            invoiced: !!item.invoiced,
          }));
        } catch (error) {
          throw new AccountingError(
            'BILLABLE_UNAVAILABLE',
            `Não deu para ler os itens de ${COMPANY_LABEL[company]}${
              error instanceof EmitterRequestError && error.status
                ? ` (HTTP ${error.status}${error.code ? ` ${error.code}` : ''})`
                : ''
            }. Nada foi emitido.`,
            502,
            { company }
          );
        }
      })
    );
    const items = uniqueItems(lists.flat());
    for (const company of companies) {
      const ids = items
        .filter(item => item.company === company)
        .map(item => item.itemId);
      const linked = await this.store.linkedItems(environment, company, ids);
      for (const item of items)
        if (item.company === company && linked.has(item.itemId))
          item.invoiced = true;
    }
    return items;
  }

  async preview(input: {
    workspaceId: string;
    userId: string;
    month: unknown;
  }) {
    if (!isMonth(input.month))
      throw new AccountingError('INVALID_MONTH', 'Informe o mês como AAAA-MM.');
    const month = input.month;
    if (monthStatus(month, new Date()) === 'FUTURE')
      throw new AccountingError('INVALID_MONTH', 'O mês ainda não começou.');
    const state = this.runtime.emitter();
    if (!state.ok)
      throw new AccountingError(
        'NFSE_UNAVAILABLE',
        `Emissor de NFS-e indisponível (${state.reason}).`,
        503
      );
    const { settings, crypto } = state.emitter;
    await this.store.expire(new Date());
    const active = await this.store.activeRequest();
    if (active)
      throw new AccountingError(
        'REQUEST_ACTIVE',
        active.status === 'RUNNING'
          ? 'Já há uma emissão em andamento.'
          : 'Já há uma prévia aguardando confirmação.',
        409,
        { request: this.requestDto(active) }
      );
    const companies: NoteCompany[] = settings.tradesEnabled
      ? ['MM', 'PAY', 'TRADES']
      : ['MM', 'PAY'];
    const items = await this.billable(month, companies, settings.environment);
    const main = planGrouped(
      items.filter(item => item.company !== 'TRADES'),
      settings.serviceCode
    );
    const trades = planGrouped(
      items.filter(item => item.company === 'TRADES'),
      settings.tradesServiceCode
    );
    const preview = {
      ...mergePreviews(main.preview, trades.preview),
      tradesDisabled: !settings.tradesEnabled,
    };
    const notes: PlannedNote[] = [...main.notes, ...trades.notes];
    const requestId = randomUUID();
    const expiresAt = new Date(Date.now() + PREVIEW_TTL_MS);
    try {
      await this.store.createRequest({
        id: requestId,
        workspaceId: input.workspaceId,
        month,
        environment: settings.environment,
        serie: settings.serie,
        preview,
        createdBy: input.userId,
        expiresAt,
        notes: notes.map((note, index) => {
          const id = randomUUID();
          return {
            id,
            position: index + 1,
            serviceCode: note.serviceCode,
            amountCents: note.amountCents,
            operations: note.operations,
            companyCents: note.companyCents,
            companyOperations: note.companyOperations,
            takerDocumentEncrypted: note.taker
              ? crypto.encrypt(
                  note.taker.document,
                  noteAad(id, 'takerDocument')
                )
              : null,
            takerNameEncrypted: note.taker
              ? crypto.encrypt(note.taker.name, noteAad(id, 'takerName'))
              : null,
            items: note.items,
          };
        }),
      });
    } catch (error) {
      this.logger.warn(
        `preview save failed: ${error instanceof Error ? error.message : 'UNKNOWN'}`
      );
      throw new AccountingError(
        'REQUEST_ACTIVE',
        'Outra prévia ou emissão começou ao mesmo tempo. Tente de novo.',
        409
      );
    }
    this.logger.log(
      `preview ${requestId} for ${month}: ${preview.notes} notes, ${preview.totalCents} cents`
    );
    return this.requestStatus(requestId);
  }

  async confirm(requestId: string, userId: string) {
    const result = await this.store.confirm(requestId, userId, new Date());
    if (result === 'expired') {
      await this.store.expire(new Date());
      throw new AccountingError(
        'PREVIEW_EXPIRED',
        'A prévia expirou. Gere outra.',
        409
      );
    }
    if (result === 'invalid')
      throw new AccountingError(
        'INVALID_STATE',
        'Este pedido não está aguardando confirmação.',
        409
      );
    this.logger.log(`request ${requestId} confirmed by ${userId}`);
    this.worker.wake();
    return this.requestStatus(requestId);
  }

  async cancel(requestId: string, userId: string) {
    const result = await this.store.cancel(requestId, userId);
    if (result === 'invalid')
      throw new AccountingError(
        'INVALID_STATE',
        'Este pedido já terminou.',
        409
      );
    this.logger.log(`request ${requestId} cancel (${result}) by ${userId}`);
    this.worker.wake();
    return this.requestStatus(requestId);
  }

  private requireCrypto() {
    const state = this.runtime.emitter();
    if (!state.ok)
      throw new AccountingError(
        'NFSE_UNAVAILABLE',
        `Emissor de NFS-e indisponível (${state.reason}).`,
        503
      );
    return state.emitter;
  }

  async listNotes(input: {
    month?: string;
    status?: string;
    limit: number;
    offset: number;
  }) {
    const state = this.runtime.emitter();
    const environment = state.ok
      ? state.emitter.settings.environment
      : undefined;
    const { rows, total } = await this.store.listNotes({
      environment,
      month: input.month,
      status: input.status,
      limit: input.limit,
      offset: input.offset,
    });
    const open = (value: string | null, aad: string) => {
      if (!value || !state.ok) return null;
      try {
        return state.emitter.crypto.decrypt(value, aad);
      } catch {
        return null;
      }
    };
    return {
      total,
      notes: rows.map(row => {
        const document = open(
          row.takerDocumentEncrypted,
          noteAad(row.id, 'takerDocument')
        );
        return {
          id: row.id,
          requestId: row.requestId,
          month: row.month,
          environment: row.environment,
          serie: row.serie,
          serviceCode: row.serviceCode,
          status: row.status,
          amountCents: row.amountCents,
          operations: row.operations,
          companyCents: row.companyCents,
          companyOperations: row.companyOperations,
          takerName: open(row.takerNameEncrypted, noteAad(row.id, 'takerName')),
          takerDocumentMasked: document ? maskDocument(document) : null,
          dpsNumber: row.dpsNumber,
          accessKey: row.accessKey,
          nfseNumber: row.nfseNumber,
          issuedAt: row.issuedAt?.toISOString() ?? null,
          hasPdf: row.hasPdf,
          lastErrorCode: row.lastErrorCode,
          lastErrorMessage: row.lastErrorMessage,
          recordStatus: row.recordStatus,
        };
      }),
    };
  }

  private fileBase(note: IssuedNote) {
    return `NFSe-${note.nfseNumber || note.dpsNumber}-${note.accessKey}`;
  }

  async noteXml(noteId: string) {
    const emitter = this.requireCrypto();
    const note = await this.store.issuedNote(noteId);
    if (!note)
      throw new AccountingError('NOT_FOUND', 'Nota não encontrada.', 404);
    const xml = emitter.crypto.decrypt(
      note.xmlEncrypted,
      noteAad(note.id, 'xml')
    );
    return {
      filename: `${this.fileBase(note)}.xml`,
      data: Buffer.from(xml, 'utf8'),
    };
  }

  async notePdf(noteId: string) {
    const emitter = this.requireCrypto();
    const note = await this.store.issuedNote(noteId);
    if (!note)
      throw new AccountingError('NOT_FOUND', 'Nota não encontrada.', 404);
    let data: Buffer;
    if (note.pdfEncrypted) {
      data = Buffer.from(
        emitter.crypto.decrypt(note.pdfEncrypted, noteAad(note.id, 'pdf')),
        'base64'
      );
    } else {
      // o PDF falhou na emissão: gera agora a partir do XML autorizado
      data = await renderDanfse(
        emitter.crypto.decrypt(note.xmlEncrypted, noteAad(note.id, 'xml'))
      );
    }
    return { filename: `${this.fileBase(note)}.pdf`, data };
  }

  async monthZip(month: unknown) {
    if (!isMonth(month))
      throw new AccountingError('INVALID_MONTH', 'Informe o mês como AAAA-MM.');
    const emitter = this.requireCrypto();
    const notes = await this.store.issuedNotesOfMonth(
      emitter.settings.environment,
      month
    );
    if (notes.length === 0)
      throw new AccountingError(
        'NOT_FOUND',
        'Nenhuma nota emitida neste mês.',
        404
      );
    const files = notes.map(note => ({
      name: `${this.fileBase(note)}.xml`,
      data: Buffer.from(
        emitter.crypto.decrypt(note.xmlEncrypted, noteAad(note.id, 'xml')),
        'utf8'
      ),
    }));
    return {
      filename: `NFSe-${month}-${emitter.settings.environment.toLowerCase()}.zip`,
      data: buildZip(files),
    };
  }

  /**
   * PDF com as retiradas de sócio do mês das empresas. Nunca sai parcial: se uma empresa não
   * responde, devolve erro em vez de um total errado (regras em `readWithdrawals`).
   */
  async withdrawalsPdf(month: unknown) {
    if (!isMonth(month) || month > new Date().toISOString().slice(0, 7))
      throw new AccountingError('INVALID_MONTH', 'Informe o mês como AAAA-MM.');
    const companies = await readWithdrawals(this.runtime.clients(), month, {
      warn: message => this.logger.warn(message),
    });
    const data = await renderWithdrawalsPdf({
      month,
      generatedAt: new Date(),
      companies,
    });
    return { filename: `Retiradas-de-socio-${month}.pdf`, data };
  }
}
