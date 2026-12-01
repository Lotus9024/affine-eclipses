import { createHash, createSign } from 'node:crypto';

import type { A1Certificate } from './certificate';
import type { NfseEnvironment } from './environment';

export const NFSE_NAMESPACE = 'http://www.sped.fazenda.gov.br/nfse';
const DSIG_NAMESPACE = 'http://www.w3.org/2000/09/xmldsig#';
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';

export interface DpsTaker {
  document: string;
  name: string;
}

export interface DpsInput {
  environment: NfseEnvironment;
  providerCnpj: string;
  municipalityCode: string;
  serie: number;
  number: number;
  issuedAt: Date;
  competenceDate: string;
  serviceCode: string;
  description: string;
  amountCents: number;
  simplesTaxPercent: string;
  taker: DpsTaker | null;
  /**
   * Leiaute NT 009: `<finNFSe>0</finNFSe>` (NFS-e regular) depois de `tpEmit` e `<indDest>0</indDest>`
   * depois do tomador. Homologação já exige; produção ainda usa o leiaute antigo (`NFSE_FIN_NFSE`).
   */
  finNfse?: boolean;
}

/** `DPS` + município (7) + tipo de inscrição (2 = CNPJ) + CNPJ (14) + série (5) + número (15). */
export function dpsId(
  input: Pick<
    DpsInput,
    'municipalityCode' | 'providerCnpj' | 'serie' | 'number'
  >
) {
  return (
    'DPS' +
    input.municipalityCode +
    '2' +
    input.providerCnpj +
    String(input.serie).padStart(5, '0') +
    String(input.number).padStart(15, '0')
  );
}

/** Texto já na forma canônica (C14N): sem caracteres de controle e com `& < >` escapados. */
function withoutControlChars(value: string): string {
  return Array.from(value, char => {
    const code = char.codePointAt(0) ?? 0;
    return code < 0x20 || code === 0x7f ? ' ' : char;
  }).join('');
}

export function xmlText(value: string, maxLength = 1000): string {
  return withoutControlChars(value)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Data e hora de Brasília (UTC−3, sem horário de verão) no formato da DPS. */
export function brasiliaDateTime(date: Date): string {
  return (
    new Date(date.getTime() - 3 * 3_600_000).toISOString().slice(0, 19) +
    '-03:00'
  );
}

export function brasiliaDate(date: Date): string {
  return brasiliaDateTime(date).slice(0, 10);
}

function takerXml(taker: DpsTaker | null): string {
  if (!taker) return '';
  const document = taker.document.replace(/\D/g, '');
  const tag = document.length === 14 ? 'CNPJ' : 'CPF';
  return `<toma><${tag}>${document}</${tag}><xNome>${xmlText(taker.name, 150)}</xNome></toma>`;
}

function reais(cents: number): string {
  return (cents / 100).toFixed(2);
}

/**
 * Monta `infDPS` exatamente na forma canônica: a mesma cadeia é usada no digest e no documento,
 * então a assinatura confere sem um canonicalizador genérico.
 */
export function buildInfDps(input: DpsInput): { id: string; xml: string } {
  const id = dpsId(input);
  const xml =
    `<infDPS xmlns="${NFSE_NAMESPACE}" Id="${id}">` +
    `<tpAmb>${input.environment === 'PRODUCAO' ? 1 : 2}</tpAmb>` +
    `<dhEmi>${brasiliaDateTime(input.issuedAt)}</dhEmi>` +
    `<verAplic>EclipSeMM-1.0</verAplic>` +
    `<serie>${input.serie}</serie>` +
    `<nDPS>${input.number}</nDPS>` +
    `<dCompet>${input.competenceDate}</dCompet>` +
    `<tpEmit>1</tpEmit>` +
    (input.finNfse ? `<finNFSe>0</finNFSe>` : '') +
    `<cLocEmi>${input.municipalityCode}</cLocEmi>` +
    `<prest><CNPJ>${input.providerCnpj}</CNPJ>` +
    `<regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib>` +
    `</prest>` +
    takerXml(input.taker) +
    // Leiaute NT 009 (produção restrita desde 24/11/2026): `indDest` logo depois do tomador; o
    // Simples Nacional não manda o grupo IBSCBS. Vai junto com o `finNFSe`.
    (input.finNfse ? `<indDest>0</indDest>` : '') +
    `<serv><locPrest><cLocPrestacao>${input.municipalityCode}</cLocPrestacao></locPrest>` +
    `<cServ><cTribNac>${input.serviceCode}</cTribNac>` +
    `<xDescServ>${xmlText(input.description)}</xDescServ></cServ></serv>` +
    `<valores><vServPrest><vServ>${reais(input.amountCents)}</vServ></vServPrest>` +
    `<trib><tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun>` +
    `<totTrib><pTotTribSN>${input.simplesTaxPercent}</pTotTribSN></totTrib></trib></valores>` +
    `</infDPS>`;
  return { id, xml };
}

/** DPS assinada (XMLDSig envelopada, C14N, RSA-SHA1), no formato aceito pela Sefin Nacional. */
export function signDps(
  input: DpsInput,
  certificate: A1Certificate
): { id: string; xml: string } {
  const inf = buildInfDps(input);
  const digest = createHash('sha1').update(inf.xml, 'utf8').digest('base64');
  const signedInfo =
    `<SignedInfo xmlns="${DSIG_NAMESPACE}">` +
    `<CanonicalizationMethod Algorithm="${C14N}"></CanonicalizationMethod>` +
    `<SignatureMethod Algorithm="${DSIG_NAMESPACE}rsa-sha1"></SignatureMethod>` +
    `<Reference URI="#${inf.id}"><Transforms>` +
    `<Transform Algorithm="${DSIG_NAMESPACE}enveloped-signature"></Transform>` +
    `<Transform Algorithm="${C14N}"></Transform></Transforms>` +
    `<DigestMethod Algorithm="${DSIG_NAMESPACE}sha1"></DigestMethod>` +
    `<DigestValue>${digest}</DigestValue></Reference></SignedInfo>`;
  const signature = createSign('RSA-SHA1')
    .update(signedInfo, 'utf8')
    .sign(certificate.privateKeyPem, 'base64');
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<DPS xmlns="${NFSE_NAMESPACE}" versao="1.00">` +
    inf.xml.replace(` xmlns="${NFSE_NAMESPACE}"`, '') +
    `<Signature xmlns="${DSIG_NAMESPACE}">` +
    signedInfo.replace(` xmlns="${DSIG_NAMESPACE}"`, '') +
    `<SignatureValue>${signature}</SignatureValue>` +
    `<KeyInfo><X509Data><X509Certificate>${certificate.certificateBase64}</X509Certificate>` +
    `</X509Data></KeyInfo></Signature></DPS>`;
  return { id: inf.id, xml };
}
