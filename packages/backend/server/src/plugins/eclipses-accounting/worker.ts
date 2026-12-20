/**
 * EclipSes: emissão das notas confirmadas. Porte do `services/nfse-issue-worker.ts` da EclipSe MM
 * (modo "Notas em conjunto"), com as reservas nas empresas do contrato:
 *
 * - A cada 5 s: expira prévias, emite (ou só confere, se o pedido foi cancelado) o pedido em
 *   andamento, registra as notas autorizadas nas empresas e libera reservas de notas que não saíram.
 * - Antes de emitir, os itens da nota são reservados em cada empresa envolvida (`POST claims`);
 *   conflito = nota recusada (`CLAIM_CONFLICT`) e reservas liberadas; empresa fora do ar = tenta
 *   de novo na próxima rodada.
 * - Cada nota é gravada `SUBMITTING` com o número antes do POST; resultado incerto vira `AMBIGUOUS`
 *   e só é reenviado (com o mesmo número) depois que a consulta pela DPS (sem o prefixo `DPS`)
 *   confirma que não houve nota.
 * - Nota autorizada vai para cada empresa (`POST invoices`, com os itens dela) em fila própria, com
 *   nova tentativa espaçada; falha nesse envio nunca reemite a nota.
 */
import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';

import { EmitterRequestError } from './emitter-client';
import { noteAad } from './field-crypto';
import { NfseAmbiguousError, NfseRejectedError } from './nfse/client';
import { renderDanfse } from './nfse/danfse';
import { dpsId, signDps } from './nfse/dps';
import type { NfseEnvironment } from './nfse/environment';
import { parseNfseXml } from './nfse/nfse-xml';
import {
  lastDayOfMonth,
  type NoteCompany,
  noteDescription,
  type Taker,
} from './plan';
import { EclipsesAccountingRuntime, type IssueEmitter } from './runtime';
import {
  EclipsesAccountingStore,
  type IssuedNote,
  type IssueRequest,
  type StoredNote,
} from './store';

const TICK_MS = 5_000;
const NOTES_PER_TICK = 5;
const RECORDS_PER_TICK = 5;
const RECORD_BASE_MS = 30_000;
const RECORD_MAX_DELAY_MS = 6 * 3_600_000;
/** Depois disto (cerca de 4 dias com o teto de 6 h), o registro fica `FAILED` para a equipe. */
const RECORD_MAX_ATTEMPTS = 20;

/** Espera antes da próxima tentativa de registro (`attempts` já conta a que falhou). */
export function recordDelayMs(attempts: number): number {
  return Math.min(
    RECORD_BASE_MS * 2 ** Math.max(0, attempts - 1),
    RECORD_MAX_DELAY_MS
  );
}

@Injectable()
export class EclipsesAccountingWorker
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(EclipsesAccountingWorker.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  /** Pausa entre notas, como no emissor da MM (a Sefin não precisa de rajada). */
  pauseMs = 300;
  now: () => Date = () => new Date();

  constructor(
    private readonly store: EclipsesAccountingStore,
    private readonly runtime: EclipsesAccountingRuntime
  ) {}

  onApplicationBootstrap() {
    if (!this.runtime.workspaceId) return;
    const run = () => {
      this.tick().catch(error => {
        this.logger.warn(
          `tick failed: ${error instanceof Error ? error.name : 'UNKNOWN'}`
        );
      });
    };
    this.timer = setInterval(run, TICK_MS);
    this.timer.unref();
    run();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Adianta a próxima rodada (depois de confirmar um pedido). */
  wake() {
    setTimeout(() => {
      this.tick().catch(() => undefined);
    }, 50).unref();
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.store.expire(this.now());
      const request = await this.store.activeRequest();
      const state = this.runtime.emitter(this.now());
      if (request?.status === 'RUNNING' && state.ok) {
        if (request.cancelledAt)
          await this.reconcileNotes(request, state.emitter);
        else await this.emitNotes(request, state.emitter);
        await this.store.refreshProgress(request.id);
      }
      if (state.ok) await this.syncRecords(state.emitter);
      await this.syncReleases();
    } finally {
      this.running = false;
    }
  }

  private dpsIdFor(emitter: IssueEmitter, serie: number, number: number) {
    return dpsId({
      municipalityCode: emitter.settings.municipalityCode,
      providerCnpj: emitter.settings.providerCnpj,
      serie,
      number,
    });
  }

  private open(
    emitter: IssueEmitter,
    value: string | null,
    aad: string
  ): string | null {
    if (!value) return null;
    try {
      return emitter.crypto.decrypt(value, aad);
    } catch {
      return null;
    }
  }

  private noteTaker(emitter: IssueEmitter, note: StoredNote): Taker | null {
    const document = this.open(
      emitter,
      note.takerDocumentEncrypted,
      noteAad(note.id, 'takerDocument')
    );
    const name = this.open(
      emitter,
      note.takerNameEncrypted,
      noteAad(note.id, 'takerName')
    );
    return document && name ? { document, name } : null;
  }

  /**
   * Garante o contador da série. Na virada, o piso vem da MM (`GET dps-floors`) ou do piso manual
   * (`NFSE_FIRST_DPS_NUMBER` > 1); sem nenhum dos dois, não emite (nunca chuta um número).
   */
  private async ensureCounter(
    emitter: IssueEmitter,
    environment: NfseEnvironment,
    serie: number
  ): Promise<boolean> {
    if (await this.store.hasCounter(environment, serie)) return true;
    if (emitter.settings.firstDpsNumber > 1) {
      await this.store.seedCounter(
        environment,
        serie,
        emitter.settings.firstDpsNumber,
        'NFSE_FIRST_DPS_NUMBER'
      );
      return true;
    }
    const mm = this.runtime.clients().MM;
    if (!mm) {
      this.logger.warn('DPS floor unavailable: MM emitter not configured');
      return false;
    }
    try {
      const { floors } = await mm.dpsFloors();
      const floor = floors.find(
        item =>
          String(item.environment).toUpperCase() === environment &&
          Number(item.serie) === serie
      );
      const next = Math.max(1, Math.floor(Number(floor?.nextNumber) || 1));
      await this.store.seedCounter(environment, serie, next, 'MM');
      this.logger.log(
        `DPS counter seeded from MM: ${environment} serie ${serie} next ${next}`
      );
      return true;
    } catch (error) {
      this.logger.warn(
        `DPS floor unavailable: ${error instanceof Error ? error.message : 'UNKNOWN'}`
      );
      return false;
    }
  }

  /** Reserva os itens da nota em cada empresa envolvida. */
  private async claimItems(
    note: StoredNote
  ): Promise<'held' | 'conflict' | 'unavailable'> {
    const items = await this.store.noteItems(note.id);
    const byCompany = new Map<NoteCompany, string[]>();
    for (const item of items) {
      const list = byCompany.get(item.company) ?? [];
      list.push(item.itemId);
      byCompany.set(item.company, list);
    }
    const clients = this.runtime.clients();
    await this.store.setClaimsStatus(note.id, 'CLAIMING');
    const conflicts: string[] = [];
    for (const [company, itemIds] of byCompany) {
      const client = clients[company];
      if (!client) return 'unavailable';
      try {
        const result = await client.claim({
          noteId: note.id,
          environment: note.environment,
          itemIds,
        });
        if (result.conflicts.length > 0)
          conflicts.push(`${company}: ${result.conflicts.length}`);
      } catch (error) {
        this.logger.warn(
          `claims deferred for note ${note.id}: ${error instanceof Error ? error.message : 'UNKNOWN'}`
        );
        return 'unavailable';
      }
    }
    if (conflicts.length > 0) {
      await this.store.noteFailed(
        note.id,
        'CLAIM_CONFLICT',
        `Itens já faturados em outra nota (${conflicts.join(', ')}).`
      );
      return 'conflict';
    }
    await this.store.setClaimsStatus(note.id, 'HELD');
    return 'held';
  }

  private async reconcileNotes(request: IssueRequest, emitter: IssueEmitter) {
    await this.store.recoverStaleNotes(request.id);
    for (const note of await this.store.listAmbiguousNotes(request.id)) {
      if (!note.dpsId) {
        await this.store.noteBackToPending(note.id, 'NO_DPS', false);
        continue;
      }
      try {
        const key = await emitter.gateway.findByDps(note.dpsId);
        if (!key) {
          // confirmado sem nota: o mesmo número volta para a fila
          await this.store.noteBackToPending(
            note.id,
            'CONFIRMED_NOT_ISSUED',
            false
          );
          continue;
        }
        await this.storeIssued(
          note,
          emitter,
          key,
          await emitter.gateway.fetchXml(key)
        );
      } catch (error) {
        this.logger.warn(
          `reconciliation deferred for note ${note.id}: ${
            error instanceof NfseAmbiguousError
              ? `${error.reason} ${error.status ?? ''} ${error.detail ?? ''}`
              : error instanceof Error
                ? error.name
                : 'UNKNOWN'
          }`
        );
      }
    }
  }

  private async emitNotes(request: IssueRequest, emitter: IssueEmitter) {
    await this.reconcileNotes(request, emitter);
    for (let index = 0; index < NOTES_PER_TICK; index += 1) {
      const next = await this.store.nextPendingNote(request.id);
      if (!next) return;
      if (!(await this.ensureCounter(emitter, next.environment, next.serie)))
        return;
      if (next.claimsStatus !== 'HELD') {
        const claimed = await this.claimItems(next);
        if (claimed === 'unavailable') return;
        if (claimed === 'conflict') continue;
      }
      const note = await this.store.claimNote({
        noteId: next.id,
        firstNumber: emitter.settings.firstDpsNumber,
        dpsId: (serie, number) => this.dpsIdFor(emitter, serie, number),
      });
      if (!note) return;
      if (!(await this.submit(note, emitter))) return;
      if (this.pauseMs > 0)
        await new Promise(resolve => setTimeout(resolve, this.pauseMs));
    }
  }

  /** Mesma nota? Valor, número da DPS e tomador do XML conferem com a nota. */
  private belongs(emitter: IssueEmitter, note: StoredNote, xml: string) {
    const parsed = parseNfseXml(xml);
    const taker = this.noteTaker(emitter, note);
    return (
      parsed.serviceCents === note.amountCents &&
      parsed.dpsNumber === String(note.dpsNumber) &&
      (parsed.taker?.document ?? null) === (taker?.document ?? null)
    );
  }

  /** Envia uma nota; `false` para a rodada (resultado incerto ou consulta fora do ar). */
  private async submit(note: StoredNote, emitter: IssueEmitter) {
    const { gateway, settings, certificate } = emitter;
    const dps = note.dpsId;
    const number = note.dpsNumber;
    if (!dps || !number) {
      await this.store.noteBackToPending(note.id, 'NO_DPS', true);
      return false;
    }
    // Antes do POST, a DPS não pode ter gerado nota: número usado fora do emissor é largado.
    let existing: string | null;
    try {
      existing = await gateway.findByDps(dps);
    } catch {
      await this.store.noteBackToPending(
        note.id,
        'PRECHECK_UNAVAILABLE',
        false
      );
      return false;
    }
    if (existing) {
      const xml = await gateway.fetchXml(existing).catch(() => null);
      if (xml && this.belongs(emitter, note, xml)) {
        await this.storeIssued(note, emitter, existing, xml);
        return true;
      }
      this.logger.error(
        `DPS number already used outside the emitter: note ${note.id} serie ${note.serie} dps ${note.dpsNumber}`
      );
      await this.store.noteBackToPending(
        note.id,
        'DPS_USED_OUTSIDE',
        xml !== null
      );
      return xml !== null;
    }
    const signed = signDps(
      {
        environment: note.environment,
        providerCnpj: settings.providerCnpj,
        municipalityCode: settings.municipalityCode,
        serie: note.serie,
        number,
        issuedAt: new Date(this.now().getTime() - 60_000),
        competenceDate: lastDayOfMonth(note.month),
        serviceCode: note.serviceCode,
        description: noteDescription(note, settings),
        amountCents: note.amountCents,
        simplesTaxPercent: settings.simplesTaxPercent,
        taker: this.noteTaker(emitter, note),
        finNfse: settings.finNfse,
      },
      certificate
    );
    try {
      const issued = await gateway.issue(signed.xml);
      await this.storeIssued(note, emitter, issued.accessKey, issued.xml);
      return true;
    } catch (error) {
      if (error instanceof NfseRejectedError) {
        const detail = error.messages
          .map(item => `${item.code}: ${item.description}`)
          .join(' | ')
          .slice(0, 500);
        // o motivo da recusa vai para o log antes da consulta, que pode falhar e esconder ele
        this.logger.warn(`note ${note.id} rejected by Sefin: ${detail}`);
        const found = await gateway.findByDps(dps).catch(() => undefined);
        if (found) {
          await this.storeIssued(
            note,
            emitter,
            found,
            await gateway.fetchXml(found)
          );
          return true;
        }
        if (found === undefined) {
          await this.store.noteAmbiguous(note.id, 'REJECTED_UNCONFIRMED');
          return false;
        }
        const codes = error.messages.map(item => item.code).join(',');
        await this.store.noteFailed(note.id, codes || 'REJECTED', detail);
        return true;
      }
      this.logger.warn(
        `note ${note.id} outcome ambiguous: ${
          error instanceof NfseAmbiguousError
            ? `${error.reason} ${error.status ?? ''} ${error.detail ?? ''}`
            : 'UNEXPECTED'
        }`
      );
      await this.store.noteAmbiguous(
        note.id,
        error instanceof NfseAmbiguousError
          ? `AMBIGUOUS_${error.status ?? error.reason}`
          : 'UNEXPECTED'
      );
      return false;
    }
  }

  private async storeIssued(
    note: StoredNote,
    emitter: IssueEmitter,
    accessKey: string,
    xml: string
  ) {
    if (!this.belongs(emitter, note, xml)) {
      this.logger.error(`DPS of note ${note.id} belongs to another note`);
      await this.store.noteFailed(
        note.id,
        'DPS_CONFLICT',
        'A DPS gerou uma nota com outro valor, número ou tomador.'
      );
      return;
    }
    const parsed = parseNfseXml(xml);
    let pdf: string | null = null;
    try {
      pdf = (await renderDanfse(xml)).toString('base64');
    } catch {
      this.logger.error(`DANFSe rendering failed for note ${note.id}`);
    }
    await this.store.noteIssued(note.id, {
      accessKey,
      nfseNumber: parsed.number,
      issuedAt: new Date(parsed.processedAt || this.now().toISOString()),
      xmlEncrypted: emitter.crypto.encrypt(xml, noteAad(note.id, 'xml')),
      pdfEncrypted: pdf
        ? emitter.crypto.encrypt(pdf, noteAad(note.id, 'pdf'))
        : null,
    });
    this.logger.log(
      `note ${note.id} issued: NFS-e ${parsed.number} (${note.environment})`
    );
  }

  /** Registra as notas autorizadas em cada empresa envolvida (com os itens dela). */
  private async syncRecords(emitter: IssueEmitter) {
    let due: IssuedNote[];
    try {
      due = await this.store.listRecordDue(this.now(), RECORDS_PER_TICK);
    } catch {
      return;
    }
    for (const note of due) {
      try {
        await this.recordNote(note, emitter);
      } catch (error) {
        this.logger.warn(
          `record of note ${note.id} deferred: ${error instanceof Error ? error.name : 'UNKNOWN'}`
        );
      }
    }
  }

  private async recordNote(note: IssuedNote, emitter: IssueEmitter) {
    const xml = this.open(emitter, note.xmlEncrypted, noteAad(note.id, 'xml'));
    if (!xml) {
      await this.store.recordResult(note.id, {
        status: 'FAILED',
        error: 'XML_UNREADABLE',
      });
      return;
    }
    const pdf = this.open(emitter, note.pdfEncrypted, noteAad(note.id, 'pdf'));
    const items = await this.store.noteItems(note.id);
    const pending = new Map<NoteCompany, string[]>();
    for (const item of items) {
      if (item.recorded) continue;
      const list = pending.get(item.company) ?? [];
      list.push(item.itemId);
      pending.set(item.company, list);
    }
    const clients = this.runtime.clients();
    const errors: string[] = [];
    let permanent = false;
    for (const [company, itemIds] of pending) {
      const client = clients[company];
      if (!client) {
        errors.push(`${company}: NOT_CONFIGURED`);
        continue;
      }
      try {
        await client.recordInvoice({
          noteId: note.id,
          environment: note.environment,
          accessKey: note.accessKey,
          number: note.nfseNumber,
          dpsNumber: String(note.dpsNumber),
          series: note.serie,
          competence: lastDayOfMonth(note.month),
          issuedAt: note.issuedAt.toISOString(),
          amountCents: note.amountCents,
          itemIds,
          xmlBase64: Buffer.from(xml, 'utf8').toString('base64'),
          pdfBase64: pdf,
        });
        await this.store.itemsRecorded(note.id, company);
      } catch (error) {
        const status =
          error instanceof EmitterRequestError ? error.status : undefined;
        // 400/409/422: a empresa recusou o registro (dados não conferem); não adianta repetir
        if (status === 400 || status === 409 || status === 422)
          permanent = true;
        errors.push(
          error instanceof EmitterRequestError
            ? `${company}: ${error.status ?? error.reason} ${error.code ?? ''}`.trim()
            : `${company}: UNEXPECTED`
        );
      }
    }
    if (errors.length === 0) {
      await this.store.recordResult(note.id, { status: 'DONE' });
      return;
    }
    const attempts = note.recordAttempts + 1;
    const error = errors.join(' | ');
    if (permanent || attempts >= RECORD_MAX_ATTEMPTS) {
      this.logger.error(`record of note ${note.id} gave up: ${error}`);
      await this.store.recordResult(note.id, { status: 'FAILED', error });
    } else {
      await this.store.recordResult(note.id, {
        status: 'PENDING',
        error,
        nextAt: new Date(this.now().getTime() + recordDelayMs(attempts)),
      });
    }
  }

  /** Libera nas empresas as reservas de notas recusadas ou canceladas. */
  private async syncReleases() {
    const due = await this.store.listReleaseDue(RECORDS_PER_TICK);
    const clients = this.runtime.clients();
    for (const note of due) {
      let ok = true;
      for (const company of await this.store.noteCompanies(note.id)) {
        const client = clients[company];
        if (!client) {
          ok = false;
          continue;
        }
        try {
          await client.release(note.id);
        } catch {
          ok = false;
        }
      }
      if (ok) await this.store.releaseDone(note.id);
    }
  }
}
