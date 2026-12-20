// EclipSes: leitura e validação da configuração da contabilidade geral (puro, sem Nest).
import type { NfseEnvironment } from './nfse/environment';

/** Campos de `AppConfigSchema['eclipsesAccounting']` (config.ts). */
export interface AccountingConfig {
  workspaceId: string;
  mmUrl: string;
  payUrl: string;
  tradesUrl: string;
  rovioletUrl: string;
  nfseEnvironment: string;
  providerCnpj: string;
  municipalityCode: string;
  simplesTaxPercent: string;
  groupedSerie: number;
  finNfse: string;
  firstDpsNumber: number;
  serviceCode: string;
  serviceDescription: string;
  tradesEnabled: boolean;
  tradesServiceCode: string;
  tradesServiceDescription: string;
  timeoutMs: number;
}

/** Máximo de partes do certificado (`NFSE_CERT_PEM_BASE64_1` a `_9`). */
const MAX_CERT_PARTS = 9;

/**
 * Base64 do PEM: `NFSE_CERT_PEM_BASE64` inteiro ou, quando ele falta ou está em branco, as partes
 * `NFSE_CERT_PEM_BASE64_1`, `_2`, … (consecutivas, até 9) concatenadas — a Square Cloud limita cada
 * valor a cerca de 4.000 caracteres. Igual ao emissor da MM.
 */
export function certificateBase64(source: NodeJS.ProcessEnv): string {
  const whole = source['NFSE_CERT_PEM_BASE64']?.replace(/\s/g, '') ?? '';
  if (whole) return whole;
  const parts: string[] = [];
  for (let index = 1; index <= MAX_CERT_PARTS; index += 1) {
    const part = source[`NFSE_CERT_PEM_BASE64_${index}`]?.replace(/\s/g, '');
    if (!part) break;
    parts.push(part);
  }
  return parts.join('');
}

export interface AccountingSecrets {
  mmSecret: string;
  paySecret: string;
  tradesSecret: string;
  rovioletSecret: string;
  certificatePem: string | null;
  certificatePassword: string | undefined;
  encryptionKey: string | undefined;
}

export function loadAccountingSecrets(
  source: NodeJS.ProcessEnv = process.env
): AccountingSecrets {
  const certificate = certificateBase64(source);
  return {
    mmSecret: source['MM_EMITTER_SECRET'] ?? '',
    paySecret: source['PAY_EMITTER_SECRET'] ?? '',
    tradesSecret: source['TRADES_EMITTER_SECRET'] ?? '',
    // no app da RoViolet o mesmo segredo se chama VIOLET_EMITTER_SECRET
    rovioletSecret: source['ROVIOLET_EMITTER_SECRET'] ?? '',
    certificatePem: certificate
      ? Buffer.from(certificate, 'base64').toString('utf8')
      : null,
    certificatePassword: source['NFSE_CERT_PASSWORD'] || undefined,
    encryptionKey: source['ECLIPSES_ACCOUNTING_ENCRYPTION_KEY'],
  };
}

/** Parâmetros fiscais validados (como o `loadNfseConfig` da MM); erro lista os campos inválidos. */
export interface NfseSettings {
  environment: NfseEnvironment;
  providerCnpj: string;
  municipalityCode: string;
  simplesTaxPercent: string;
  serie: number;
  finNfse: boolean;
  firstDpsNumber: number;
  serviceCode: string;
  serviceDescription: string;
  tradesEnabled: boolean;
  tradesServiceCode: string;
  tradesServiceDescription: string;
  timeoutMs: number;
}

export function nfseSettings(config: AccountingConfig): NfseSettings {
  const invalid: string[] = [];
  const env = String(config.nfseEnvironment).trim().toLowerCase();
  if (env !== 'homologacao' && env !== 'producao')
    invalid.push('NFSE_ENVIRONMENT');
  if (!/^\d{14}$/.test(config.providerCnpj)) invalid.push('NFSE_PROVIDER_CNPJ');
  if (!/^\d{7}$/.test(config.municipalityCode))
    invalid.push('NFSE_MUNICIPALITY_CODE');
  if (!/^\d{1,2}\.\d{2}$/.test(config.simplesTaxPercent))
    invalid.push('NFSE_SIMPLES_TAX_PERCENT');
  const serie = Number(config.groupedSerie);
  if (!Number.isInteger(serie) || serie < 1 || serie > 99999)
    invalid.push('NFSE_GROUPED_SERIE');
  const fin = String(config.finNfse ?? '').trim();
  if (fin && fin !== 'sim' && fin !== 'nao') invalid.push('NFSE_FIN_NFSE');
  if (!/^\d{6}$/.test(config.serviceCode)) invalid.push('NFSE_SERVICE_CODE');
  if (!/^\d{6}$/.test(config.tradesServiceCode))
    invalid.push('NFSE_TRADES_SERVICE_CODE');
  const description = String(config.serviceDescription ?? '').trim();
  const tradesDescription = String(
    config.tradesServiceDescription ?? ''
  ).trim();
  if (description.length < 5 || description.length > 900)
    invalid.push('NFSE_SERVICE_DESCRIPTION');
  if (tradesDescription.length < 5 || tradesDescription.length > 900)
    invalid.push('NFSE_TRADES_SERVICE_DESCRIPTION');
  if (invalid.length)
    throw new Error(`Configuração NFS-e inválida: ${invalid.join(', ')}.`);
  const environment: NfseEnvironment =
    env === 'producao' ? 'PRODUCAO' : 'HOMOLOGACAO';
  return {
    environment,
    providerCnpj: config.providerCnpj,
    municipalityCode: config.municipalityCode,
    simplesTaxPercent: config.simplesTaxPercent,
    serie,
    finNfse: fin ? fin === 'sim' : environment === 'HOMOLOGACAO',
    firstDpsNumber: Math.max(1, Math.floor(Number(config.firstDpsNumber) || 1)),
    serviceCode: config.serviceCode,
    serviceDescription: description,
    tradesEnabled: !!config.tradesEnabled,
    tradesServiceCode: config.tradesServiceCode,
    tradesServiceDescription: tradesDescription,
    timeoutMs: Math.min(
      600_000,
      Math.max(1_000, Number(config.timeoutMs) || 60_000)
    ),
  };
}
