// EclipSes: monta, a partir da configuração, os clientes das empresas, o emissor (certificado A1 +
// Sefin Nacional) e a cifra dos dados guardados. Recalcula quando a configuração muda.
import { createHash } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { Config } from '../../base';
import { EmitterClient } from './emitter-client';
import { FieldCrypto, parseEncryptionKey } from './field-crypto';
import { type A1Certificate, loadA1Certificate } from './nfse/certificate';
import { type NfseGateway, NfseNacionalClient } from './nfse/client';
import type { Company } from './plan';
import {
  type AccountingSecrets,
  loadAccountingSecrets,
  type NfseSettings,
  nfseSettings,
} from './settings';

export type EmitterUnavailableReason =
  | 'NOT_CONFIGURED'
  | 'CONFIG_INVALID'
  | 'CERTIFICATE_REJECTED'
  | 'ENCRYPTION_KEY_MISSING';

export interface IssueEmitter {
  gateway: NfseGateway;
  certificate: A1Certificate;
  settings: NfseSettings;
  crypto: FieldCrypto;
}

type EmitterState =
  | { ok: true; emitter: IssueEmitter }
  | { ok: false; reason: EmitterUnavailableReason; detail?: string };

@Injectable()
export class EclipsesAccountingRuntime {
  private readonly logger = new Logger(EclipsesAccountingRuntime.name);
  private emitterKey = '';
  private emitterState: EmitterState | null = null;
  private clientsKey = '';
  private clientsCache: Record<Company, EmitterClient | null> | null = null;
  /** Troca o `fetch` nos testes. */
  fetchImpl: typeof fetch | undefined;

  constructor(private readonly config: Config) {}

  private get cfg() {
    return this.config.eclipsesAccounting;
  }

  private secrets(): AccountingSecrets {
    return loadAccountingSecrets(process.env);
  }

  /** Workspace privado autorizado (vazio: rotas desligadas). */
  get workspaceId(): string {
    return String(this.cfg.workspaceId ?? '').trim();
  }

  get tradesEnabled(): boolean {
    return !!this.cfg.tradesEnabled;
  }

  clients(): Record<Company, EmitterClient | null> {
    const secrets = this.secrets();
    const entries: Array<[Company, string, string]> = [
      ['MM', this.cfg.mmUrl, secrets.mmSecret],
      ['PAY', this.cfg.payUrl, secrets.paySecret],
      ['TRADES', this.cfg.tradesUrl, secrets.tradesSecret],
      ['ROVIOLET', this.cfg.rovioletUrl, secrets.rovioletSecret],
    ];
    const key = createHash('sha256')
      .update(JSON.stringify(entries))
      .digest('hex');
    if (this.clientsCache && key === this.clientsKey) return this.clientsCache;
    const result = {} as Record<Company, EmitterClient | null>;
    for (const [company, url, secret] of entries) {
      const ok = /^https?:\/\//.test(String(url ?? '')) && secret.length >= 32;
      if (!ok && (url || secret))
        this.logger.warn(
          `${company}: URL ou segredo do emissor inválido (segredo ≥ 32 caracteres)`
        );
      result[company] = ok
        ? new EmitterClient(company, url, secret, this.fetchImpl as never)
        : null;
    }
    this.clientsKey = key;
    this.clientsCache = result;
    return result;
  }

  /** Emissor pronto ou o motivo de não estar (mostrado no painel). */
  emitter(now = new Date()): EmitterState {
    const secrets = this.secrets();
    const key = createHash('sha256')
      .update(
        JSON.stringify([
          this.cfg,
          secrets.certificatePem,
          secrets.certificatePassword,
          secrets.encryptionKey,
          // revalida o vencimento do certificado uma vez por dia
          now.toISOString().slice(0, 10),
        ])
      )
      .digest('hex');
    if (this.emitterState && key === this.emitterKey) return this.emitterState;
    this.emitterKey = key;
    this.emitterState = this.buildEmitter(secrets, now);
    if (!this.emitterState.ok)
      this.logger.warn(
        `Emissor NFS-e indisponível: ${this.emitterState.reason}${
          this.emitterState.detail ? ` (${this.emitterState.detail})` : ''
        }`
      );
    return this.emitterState;
  }

  private buildEmitter(secrets: AccountingSecrets, now: Date): EmitterState {
    if (!secrets.certificatePem) return { ok: false, reason: 'NOT_CONFIGURED' };
    let settings: NfseSettings;
    try {
      settings = nfseSettings(this.cfg);
    } catch (error) {
      return {
        ok: false,
        reason: 'CONFIG_INVALID',
        detail: error instanceof Error ? error.message : undefined,
      };
    }
    const key = parseEncryptionKey(secrets.encryptionKey);
    if (!key) return { ok: false, reason: 'ENCRYPTION_KEY_MISSING' };
    let certificate: A1Certificate;
    try {
      certificate = loadA1Certificate(
        secrets.certificatePem,
        secrets.certificatePassword,
        settings.providerCnpj,
        now
      );
    } catch (error) {
      return {
        ok: false,
        reason: 'CERTIFICATE_REJECTED',
        detail: error instanceof Error ? error.message : undefined,
      };
    }
    return {
      ok: true,
      emitter: {
        settings,
        certificate,
        crypto: new FieldCrypto(key),
        gateway: new NfseNacionalClient(
          settings.environment,
          certificate,
          settings.timeoutMs
        ),
      },
    };
  }
}
