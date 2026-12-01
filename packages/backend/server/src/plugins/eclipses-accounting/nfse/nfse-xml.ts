/** Leitura dos campos da NFS-e autorizada, sem parser genérico: o XML vem da Sefin Nacional. */

function decode(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number(code))
    )
    .replace(/&amp;/g, '&');
}

/** Conteúdo do primeiro elemento `name` (com ou sem prefixo), ou `''`. */
export function section(xml: string, name: string): string {
  const match = new RegExp(
    `<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`
  ).exec(xml);
  return match?.[1] ?? '';
}

export function text(xml: string, name: string): string {
  return decode(section(xml, name)).trim();
}

export interface NfseDocument {
  accessKey: string;
  environment: 'PRODUCAO' | 'HOMOLOGACAO';
  number: string;
  dfseNumber: string;
  processedAt: string;
  issuedAt: string;
  competence: string;
  dpsSerie: string;
  dpsNumber: string;
  issuePlace: string;
  incidencePlace: string;
  provider: {
    cnpj: string;
    name: string;
    address: string;
    city: string;
    phone: string;
    email: string;
  };
  taker: { document: string; name: string } | null;
  service: {
    code: string;
    nationalDescription: string;
    description: string;
    place: string;
  };
  serviceCents: number;
  netCents: number;
  simplesTaxPercent: string;
}

function cents(value: string): number {
  return value ? Math.round(Number(value) * 100) : 0;
}

export function parseNfseXml(xml: string): NfseDocument {
  const inf = section(xml, 'infNFSe');
  const id = /<(?:\w+:)?infNFSe[^>]*\sId="NFS([0-9A-Z]{50})"/.exec(xml)?.[1];
  if (!inf || !id) throw new Error('XML de NFS-e sem infNFSe.');
  const emit = section(inf, 'emit');
  const address = section(emit, 'enderNac');
  const dps = section(inf, 'infDPS');
  const taker = section(dps, 'toma');
  const takerDocument = text(taker, 'CPF') || text(taker, 'CNPJ');
  const service = section(dps, 'serv');
  return {
    accessKey: id,
    environment:
      (text(dps, 'tpAmb') || text(inf, 'ambGer')) === '1'
        ? 'PRODUCAO'
        : 'HOMOLOGACAO',
    number: text(inf, 'nNFSe'),
    dfseNumber: text(inf, 'nDFSe'),
    processedAt: text(inf, 'dhProc'),
    issuedAt: text(dps, 'dhEmi'),
    competence: text(dps, 'dCompet'),
    dpsSerie: text(dps, 'serie'),
    dpsNumber: text(dps, 'nDPS'),
    issuePlace: text(inf, 'xLocEmi'),
    incidencePlace: text(inf, 'xLocIncid'),
    provider: {
      cnpj: text(emit, 'CNPJ'),
      name: text(emit, 'xNome'),
      address: [
        text(address, 'xLgr'),
        text(address, 'nro'),
        text(address, 'xBairro'),
      ]
        .filter(Boolean)
        .join(', '),
      city: [text(inf, 'xLocEmi'), text(address, 'UF')]
        .filter(Boolean)
        .join(' / '),
      phone: text(emit, 'fone'),
      email: text(emit, 'email'),
    },
    taker: takerDocument
      ? { document: takerDocument, name: text(taker, 'xNome') }
      : null,
    service: {
      code: text(service, 'cTribNac'),
      nationalDescription: text(inf, 'xTribNac'),
      description: text(service, 'xDescServ'),
      place: text(inf, 'xLocPrestacao'),
    },
    serviceCents: cents(text(section(dps, 'vServPrest'), 'vServ')),
    netCents: cents(text(section(inf, 'valores'), 'vLiq')),
    simplesTaxPercent: text(dps, 'pTotTribSN'),
  };
}
