// EclipSes: porte do DANFSe do emissor da EclipSe MM (apps/bot-mm/src/integrations/nfse/danfse.ts);
// só o QR Code mudou (vetor em vez de PNG do pacote `qrcode`).
import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
  StandardFonts,
} from 'pdf-lib';

import { type NfseDocument, parseNfseXml } from './nfse-xml';
import { encodeQr } from './qr';

/**
 * DANFSe gerado pelo emissor a partir do XML autorizado. A API nacional de DANFSe foi suspensa em
 * 03/08/2026 (NT 008/2026); o PDF segue os blocos do leiaute v2.0: identificação, prestador,
 * tomador, serviço, tributos, valores e informações complementares, com QR Code de consulta.
 */
const PUBLIC_QUERY: Record<NfseDocument['environment'], string> = {
  PRODUCAO: 'https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=',
  HOMOLOGACAO:
    'https://www.producaorestrita.nfse.gov.br/ConsultaPublica/?tpc=1&chave=',
};

const PAGE = { width: 595.28, height: 841.89, margin: 28 };
const INK = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.38, 0.38, 0.42);
const LINE = rgb(0.72, 0.72, 0.75);
const SHADE = rgb(0.9, 0.9, 0.9);

/** Fontes padrão do PDF usam WinAnsi: caracteres fora dela viram `?` em vez de falhar. */
const WIN_ANSI_EXTRA = new Set([
  0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x20ac,
]);

function safe(value: string): string {
  return Array.from(value.normalize('NFC'), char => {
    const code = char.codePointAt(0) ?? 0;
    const printable =
      (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff);
    return printable || WIN_ANSI_EXTRA.has(code) ? char : '?';
  }).join('');
}

function money(cents: number): string {
  return `R$ ${(cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function document(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 11)
    return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (digits.length === 14)
    return digits.replace(
      /(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/,
      '$1.$2.$3/$4-$5'
    );
  return value;
}

function dateTime(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
  if (!match) return value;
  const [, y, m, d, hh, mm] = match;
  return hh ? `${d}/${m}/${y} ${hh}:${mm}` : `${d}/${m}/${y}`;
}

function serviceCode(code: string): string {
  return code.length === 6
    ? `${code.slice(0, 2)}.${code.slice(2, 4)}.${code.slice(4)}`
    : code;
}

class Writer {
  y = PAGE.height - PAGE.margin;

  constructor(
    readonly page: PDFPage,
    readonly regular: PDFFont,
    readonly bold: PDFFont
  ) {}

  get width(): number {
    return PAGE.width - PAGE.margin * 2;
  }

  wrap(
    value: string,
    size: number,
    width: number,
    font = this.regular
  ): string[] {
    const lines: string[] = [];
    for (const paragraph of value.split('\n').map(safe)) {
      let line = '';
      for (const word of paragraph.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) <= width) {
          line = next;
          continue;
        }
        if (line) lines.push(line);
        // Palavra maior que a coluna (link, chave): quebra por caractere.
        line = '';
        for (const char of word) {
          if (line && font.widthOfTextAtSize(line + char, size) > width) {
            lines.push(line);
            line = '';
          }
          line += char;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  title(label: string): void {
    this.y -= 6;
    this.page.drawRectangle({
      x: PAGE.margin,
      y: this.y - 13,
      width: this.width,
      height: 13,
      color: SHADE,
    });
    this.page.drawText(safe(label.toUpperCase()), {
      x: PAGE.margin + 4,
      y: this.y - 10,
      size: 7.5,
      font: this.bold,
      color: INK,
    });
    this.y -= 13;
  }

  /** Linha de campos: cada um com rótulo pequeno e valor, dividindo a largura em colunas. */
  fields(
    items: Array<[string, string, number?]>,
    options: { shade?: string } = {}
  ): void {
    const total = items.reduce((sum, item) => sum + (item[2] ?? 1), 0);
    let x = PAGE.margin;
    const heights = items.map(([, value, span]) => {
      const width = (this.width * (span ?? 1)) / total - 8;
      return this.wrap(value || '—', 8.5, width, this.bold).length;
    });
    const height = 14 + Math.max(...heights) * 10;
    for (const [label, value, span] of items) {
      const width = (this.width * (span ?? 1)) / total;
      if (options.shade === label)
        this.page.drawRectangle({
          x,
          y: this.y - height,
          width,
          height,
          color: SHADE,
        });
      this.page.drawRectangle({
        x,
        y: this.y - height,
        width,
        height,
        borderColor: LINE,
        borderWidth: 0.5,
      });
      this.page.drawText(safe(label), {
        x: x + 4,
        y: this.y - 9,
        size: 6.5,
        font: this.regular,
        color: MUTED,
      });
      this.wrap(value || '—', 8.5, width - 8, this.bold).forEach(
        (line, index) => {
          this.page.drawText(line, {
            x: x + 4,
            y: this.y - 20 - index * 10,
            size: 8.5,
            font: this.bold,
            color: INK,
          });
        }
      );
      x += width;
    }
    this.y -= height;
  }
}

/**
 * QR Code em vetor (correção M, margem de 1 módulo, como o PNG do emissor da MM), com cada
 * sequência de módulos escuros de uma linha num só retângulo.
 */
function drawQr(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  size: number
): void {
  const qr = encodeQr(text, 'M');
  const cell = size / (qr.size + 2);
  page.drawRectangle({ x, y, width: size, height: size, color: rgb(1, 1, 1) });
  qr.modules.forEach((row, rowIndex) => {
    let start = -1;
    for (let col = 0; col <= qr.size; col += 1) {
      const dark = col < qr.size && row[col];
      if (dark && start < 0) start = col;
      if (!dark && start >= 0) {
        page.drawRectangle({
          x: x + (start + 1) * cell,
          y: y + size - (rowIndex + 2) * cell,
          width: (col - start) * cell,
          height: cell,
          color: rgb(0, 0, 0),
        });
        start = -1;
      }
    }
  });
}

export async function renderDanfse(xml: string): Promise<Buffer> {
  const nfse = parseNfseXml(xml);
  const pdf = await PDFDocument.create();
  pdf.setTitle(`DANFSe ${nfse.number} - ${nfse.provider.name}`);
  pdf.setProducer('EclipSes Contabilidade');
  pdf.setCreationDate(new Date());
  const page = pdf.addPage([PAGE.width, PAGE.height]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const out = new Writer(page, regular, bold);
  const queryUrl = PUBLIC_QUERY[nfse.environment] + nfse.accessKey;

  // Cabeçalho: título, aviso de homologação e QR Code (mínimo 1,52 cm; aqui 2,5 cm).
  const top = out.y;
  page.drawText('DANFSe v2.0', {
    x: PAGE.margin,
    y: top - 16,
    size: 15,
    font: bold,
    color: INK,
  });
  page.drawText('Documento Auxiliar da NFS-e', {
    x: PAGE.margin,
    y: top - 30,
    size: 9,
    font: regular,
    color: MUTED,
  });
  if (nfse.environment === 'HOMOLOGACAO') {
    page.drawText('NFS-e SEM VALIDADE JURÍDICA', {
      x: PAGE.margin,
      y: top - 46,
      size: 11,
      font: bold,
      color: rgb(0.75, 0.1, 0.1),
    });
  }
  drawQr(page, queryUrl, PAGE.width - PAGE.margin - 72, top - 72, 72);
  out
    .wrap(
      'Consulte a autenticidade no Portal Nacional da NFS-e lendo o QR Code.',
      7,
      150
    )
    .forEach((line, index) =>
      page.drawText(line, {
        x: PAGE.width - PAGE.margin - 236,
        y: top - 20 - index * 9,
        size: 7,
        font: regular,
        color: MUTED,
      })
    );
  out.y = top - 80;

  out.title('Identificação da NFS-e');
  out.fields([
    ['Número da NFS-e', nfse.number],
    ['Competência', dateTime(nfse.competence)],
    ['Data e hora da emissão', dateTime(nfse.processedAt || nfse.issuedAt)],
    ['Município de emissão', nfse.issuePlace],
  ]);
  out.fields([
    ['Chave de acesso', nfse.accessKey, 3],
    ['DPS (série / número)', `${nfse.dpsSerie} / ${nfse.dpsNumber}`],
  ]);

  out.title('Prestador do serviço');
  out.fields([
    ['CNPJ', document(nfse.provider.cnpj)],
    ['Nome / razão social', nfse.provider.name, 3],
  ]);
  out.fields([
    ['Endereço', nfse.provider.address, 2],
    ['Município / UF', nfse.provider.city],
    ['Regime', 'Simples Nacional (ME/EPP)'],
  ]);
  out.fields([
    ['Telefone', nfse.provider.phone],
    ['E-mail', nfse.provider.email, 3],
  ]);

  out.title('Tomador do serviço');
  if (nfse.taker)
    out.fields([
      ['CPF / CNPJ', document(nfse.taker.document)],
      ['Nome / razão social', nfse.taker.name, 3],
    ]);
  else out.fields([['Tomador', 'Tomador não identificado']]);

  out.title('Serviço prestado');
  out.fields([
    ['Código de tributação nacional', serviceCode(nfse.service.code)],
    ['Descrição do código', nfse.service.nationalDescription, 3],
  ]);
  out.fields([
    ['Local da prestação', nfse.service.place],
    ['Descrição do serviço', nfse.service.description, 3],
  ]);

  out.title('Tributos');
  out.fields([
    ['ISSQN', 'Operação tributável'],
    ['Município de incidência', nfse.incidencePlace],
    ['Retenção do ISSQN', 'Não retido'],
    ['IBS / CBS', 'Não destacado (Simples Nacional, transição 2026)'],
  ]);

  out.title('Valores');
  out.fields(
    [
      ['Valor do serviço', money(nfse.serviceCents)],
      [
        'Descontos e retenções',
        money(Math.max(0, nfse.serviceCents - nfse.netCents)),
      ],
      ['Valor líquido da NFS-e + IBS/CBS', money(nfse.netCents)],
    ],
    { shade: 'Valor líquido da NFS-e + IBS/CBS' }
  );

  out.title('Informações complementares');
  const approx = nfse.simplesTaxPercent
    ? `Valor aproximado dos tributos: ${money(Math.round((nfse.serviceCents * Number(nfse.simplesTaxPercent)) / 100))} (${nfse.simplesTaxPercent.replace('.', ',')}%), conforme Simples Nacional.`
    : 'Valor aproximado dos tributos não informado.';
  out.fields([['Observações', `${approx}\nConsulta: ${queryUrl}`]]);

  return Buffer.from(await pdf.save());
}
