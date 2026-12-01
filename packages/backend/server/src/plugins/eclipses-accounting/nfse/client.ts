import { request } from 'node:https';
import { gunzipSync, gzipSync } from 'node:zlib';

import type { A1Certificate } from './certificate';
import type { NfseEnvironment } from './environment';

const SEFIN_BASE: Record<NfseEnvironment, string> = {
  HOMOLOGACAO: 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional',
  PRODUCAO: 'https://sefin.nfse.gov.br/SefinNacional',
};

export interface NfseMessage {
  code: string;
  description: string;
}

/** A Sefin respondeu e recusou a DPS: nenhuma nota foi gerada. */
export class NfseRejectedError extends Error {
  constructor(readonly messages: NfseMessage[]) {
    super(
      `NFS-e recusada: ${messages.map(item => item.code).join(', ') || 'sem código'}.`
    );
    this.name = 'NfseRejectedError';
  }
}

/** Sem resposta conclusiva (rede, tempo, 5xx, autenticação): a nota pode ou não existir. */
export class NfseAmbiguousError extends Error {
  constructor(
    readonly reason: string,
    readonly status?: number,
    /** Códigos e textos da Sefin, quando vierem (sem dados do tomador), para o log. */
    readonly detail?: string
  ) {
    super(
      `Resultado da NFS-e incerto: ${reason}${status ? ` (HTTP ${status})` : ''}.`
    );
    this.name = 'NfseAmbiguousError';
  }
}

export interface IssuedNfse {
  accessKey: string;
  dpsId: string;
  xml: string;
  processedAt: string | null;
}

export interface NfseGateway {
  issue(signedDpsXml: string): Promise<IssuedNfse>;
  /** Chave da NFS-e gerada a partir da DPS, ou `null` se a DPS não gerou nota. */
  findByDps(dpsId: string): Promise<string | null>;
  fetchXml(accessKey: string): Promise<string>;
}

interface RawResponse {
  status: number;
  body: string;
}

function messagesFrom(body: unknown): NfseMessage[] {
  const source = body as Record<string, unknown> | null;
  // A Sefin usa `erros` (lista) na emissão e às vezes `erro` (objeto ou lista) nas consultas.
  const raw =
    source?.['erros'] ??
    source?.['Erros'] ??
    source?.['erro'] ??
    source?.['Erro'];
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? [raw]
      : null;
  if (!list) return [];
  return list.map((item: Record<string, unknown>) => ({
    code: String(item['Codigo'] ?? item['codigo'] ?? ''),
    description: String(item['Descricao'] ?? item['descricao'] ?? '').slice(
      0,
      500
    ),
  }));
}

/** Resumo da resposta da Sefin para o log: só códigos e descrições, nunca o XML. */
function detailOf(body: unknown, rawBody?: string): string | undefined {
  const messages = messagesFrom(body);
  // Sem lista de erros reconhecida: o começo do corpo, sem dígitos longos (nunca CPF/CNPJ no log).
  if (messages.length === 0)
    return rawBody?.trim()
      ? rawBody
          .trim()
          .replace(/\d{11,}/g, '#')
          .slice(0, 300)
      : undefined;
  return messages
    .map(item => `${item.code}: ${item.description}`)
    .join(' | ')
    .slice(0, 500);
}

function unzip(value: unknown): string {
  if (typeof value !== 'string' || !value)
    throw new NfseAmbiguousError('XML ausente na resposta');
  return gunzipSync(Buffer.from(value, 'base64')).toString('utf8');
}

/** Cliente da Sefin Nacional: mTLS com o A1 da empresa; `node:https` usa HTTP/1.1, exigido pela Sefin. */
export class NfseNacionalClient implements NfseGateway {
  private readonly base: string;

  constructor(
    environment: NfseEnvironment,
    private readonly certificate: A1Certificate,
    private readonly timeoutMs = 60_000
  ) {
    this.base = SEFIN_BASE[environment];
  }

  async issue(signedDpsXml: string): Promise<IssuedNfse> {
    const response = await this.send('POST', '/nfse', {
      dpsXmlGZipB64: gzipSync(Buffer.from(signedDpsXml, 'utf8')).toString(
        'base64'
      ),
    });
    const body = this.json(response);
    if (response.status === 200 || response.status === 201) {
      const success = body as {
        chaveAcesso?: string;
        idDps?: string;
        nfseXmlGZipB64?: string;
        dataHoraProcessamento?: string;
      };
      if (!success.chaveAcesso)
        throw new NfseAmbiguousError('chave ausente na resposta');
      return {
        accessKey: success.chaveAcesso,
        dpsId: success.idDps ?? '',
        xml: unzip(success.nfseXmlGZipB64),
        processedAt: success.dataHoraProcessamento ?? null,
      };
    }
    const messages = messagesFrom(body);
    if (
      (response.status === 400 || response.status === 422) &&
      messages.length > 0
    ) {
      throw new NfseRejectedError(messages);
    }
    throw new NfseAmbiguousError(
      'resposta inesperada',
      response.status,
      detailOf(body, response.body)
    );
  }

  async findByDps(dpsId: string): Promise<string | null> {
    // A consulta quer só os 42 números do Id (sem o prefixo `DPS`): com ele a Sefin responde E2400.
    const digits = dpsId.replace(/^DPS/, '');
    const response = await this.send(
      'GET',
      `/dps/${encodeURIComponent(digits)}`
    );
    if (response.status === 404) return null;
    if (response.status !== 200)
      throw new NfseAmbiguousError(
        'consulta da DPS',
        response.status,
        detailOf(this.json(response), response.body)
      );
    const key = (this.json(response) as { chaveAcesso?: string }).chaveAcesso;
    if (!key) throw new NfseAmbiguousError('consulta da DPS sem chave');
    return key;
  }

  async fetchXml(accessKey: string): Promise<string> {
    const response = await this.send(
      'GET',
      `/nfse/${encodeURIComponent(accessKey)}`
    );
    if (response.status !== 200)
      throw new NfseAmbiguousError(
        'consulta da NFS-e',
        response.status,
        detailOf(this.json(response), response.body)
      );
    return unzip(
      (this.json(response) as { nfseXmlGZipB64?: string }).nfseXmlGZipB64
    );
  }

  private json(response: RawResponse): unknown {
    try {
      return JSON.parse(response.body) as unknown;
    } catch {
      return null;
    }
  }

  private send(
    method: 'GET' | 'POST',
    path: string,
    payload?: unknown
  ): Promise<RawResponse> {
    const body = payload === undefined ? undefined : JSON.stringify(payload);
    return new Promise((resolve, reject) => {
      const req = request(
        `${this.base}${path}`,
        {
          method,
          key: this.certificate.privateKeyPem,
          cert: this.certificate.certificateChainPem,
          timeout: this.timeoutMs,
          headers: {
            Accept: 'application/json',
            ...(body
              ? {
                  'Content-Type': 'application/json',
                  'Content-Length': Buffer.byteLength(body),
                }
              : {}),
          },
        },
        res => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () =>
            resolve({
              status: res.statusCode ?? 0,
              body: Buffer.concat(chunks).toString('utf8'),
            })
          );
          res.on('error', () =>
            reject(new NfseAmbiguousError('resposta interrompida'))
          );
        }
      );
      req.on('timeout', () =>
        req.destroy(new NfseAmbiguousError('tempo esgotado'))
      );
      req.on('error', error =>
        reject(
          error instanceof NfseAmbiguousError
            ? error
            : new NfseAmbiguousError('rede')
        )
      );
      req.end(body);
    });
  }
}
