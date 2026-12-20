// EclipSes: PDF "Retiradas de sócio" do mês, com as retiradas das empresas (MM, Pay, TradeS e,
// quando configurada, RoViolet), o total de cada empresa e o total geral. Os dados vêm da rota
// `transactions` de cada empresa com `kind=PARTNER_WITHDRAWAL`; a retirada continua sendo feita e
// registrada no site de cada empresa.
import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
  StandardFonts,
} from 'pdf-lib';

import type { EmitterTransaction } from './emitter-client';
import type { Company } from './plan';

const PAGE = { width: 595.28, height: 841.89, margin: 36 };
const INK = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.4, 0.4, 0.44);
const LINE = rgb(0.78, 0.78, 0.8);
const SHADE = rgb(0.93, 0.93, 0.94);

export const COMPANY_NAME: Record<Company, string> = {
  MM: 'EclipSe MM',
  PAY: 'EclipSePay',
  TRADES: 'EclipSe TradeS',
  ROVIOLET: 'RoViolet',
};

const STATUS_LABEL: Record<EmitterTransaction['status'], string> = {
  COMPLETED: 'Concluída',
  PENDING: 'Pendente',
  FAILED: 'Falhou',
  CANCELLED: 'Cancelada',
};

/** Só caracteres que a Helvetica padrão (WinAnsi) desenha. */
function safe(text: string) {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E -ÿ—–•]/g, '');
}

export function brl(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function dateBr(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function monthName(month: string) {
  const [year, index] = month.split('-').map(Number) as [number, number];
  const name = new Date(Date.UTC(year, index - 1, 15)).toLocaleString('pt-BR', {
    month: 'long',
    timeZone: 'UTC',
  });
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} de ${year}`;
}

/** Início e fim do mês no horário de Brasília (UTC-3, sem horário de verão). */
export function monthRange(month: string) {
  const [year, index] = month.split('-').map(Number) as [number, number];
  const from = new Date(Date.UTC(year, index - 1, 1, 3));
  const to = new Date(Date.UTC(year, index, 1, 3) - 1);
  return { from: from.toISOString(), to: to.toISOString() };
}

/** Valor da retirada sempre positivo (cada empresa pode mandar como saída negativa). */
export const withdrawalCents = (item: EmitterTransaction) =>
  Math.abs(item.amountCents);

/** Só retiradas concluídas entram nos totais; as outras aparecem na lista, marcadas. */
export const countsInTotal = (item: EmitterTransaction) =>
  item.status === 'COMPLETED';

export async function renderWithdrawalsPdf(input: {
  month: string;
  generatedAt: Date;
  companies: Array<{ company: Company; items: EmitterTransaction[] }>;
}): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Retiradas de sócio — ${monthName(input.month)}`);
  pdf.setProducer('EclipSes');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const left = PAGE.margin;
  const right = PAGE.width - PAGE.margin;
  const cols = {
    date: left + 6,
    desc: left + 112,
    status: right - 168,
    value: right - 6,
  };

  let page: PDFPage = pdf.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - PAGE.margin;

  const text = (
    value: string,
    x: number,
    size: number,
    font: PDFFont = regular,
    color = INK
  ) => page.drawText(safe(value), { x, y, size, font, color });
  const textRight = (
    value: string,
    x: number,
    size: number,
    font: PDFFont = regular,
    color = INK
  ) => {
    const clean = safe(value);
    page.drawText(clean, {
      x: x - font.widthOfTextAtSize(clean, size),
      y,
      size,
      font,
      color,
    });
  };
  const fit = (value: string, width: number, size: number) => {
    let clean = safe(value);
    while (clean.length > 1 && regular.widthOfTextAtSize(clean, size) > width)
      clean = clean.slice(0, -2) + '…';
    return clean;
  };
  const rule = (color = LINE) =>
    page.drawLine({
      start: { x: left, y },
      end: { x: right, y },
      thickness: 0.6,
      color,
    });
  const ensure = (height: number) => {
    if (y - height >= PAGE.margin + 24) return;
    page = pdf.addPage([PAGE.width, PAGE.height]);
    y = PAGE.height - PAGE.margin;
  };

  // Cabeçalho
  text('Retiradas de sócio', left, 18, bold);
  y -= 20;
  text(monthName(input.month), left, 12, regular, MUTED);
  textRight(
    `Gerado em ${dateBr(input.generatedAt.toISOString())}`,
    right,
    9,
    regular,
    MUTED
  );
  y -= 10;
  rule(INK);
  y -= 22;

  // Resumo
  let grand = 0;
  const totals = input.companies.map(({ company, items }) => {
    const done = items.filter(countsInTotal);
    const cents = done.reduce((sum, item) => sum + withdrawalCents(item), 0);
    grand += cents;
    return { company, cents, count: done.length };
  });
  text('Resumo', left, 11, bold);
  y -= 16;
  for (const row of totals) {
    text(COMPANY_NAME[row.company], left + 6, 10);
    text(
      `${row.count} ${row.count === 1 ? 'retirada' : 'retiradas'}`,
      cols.status,
      10,
      regular,
      MUTED
    );
    textRight(brl(row.cents), cols.value, 10);
    y -= 15;
  }
  y += 5;
  rule();
  y -= 15;
  text('Total geral', left + 6, 11, bold);
  textRight(brl(grand), cols.value, 11, bold);
  y -= 30;

  // Detalhe por empresa
  for (const { company, items } of input.companies) {
    ensure(70);
    text(COMPANY_NAME[company], left, 11, bold);
    y -= 8;
    page.drawRectangle({
      x: left,
      y: y - 14,
      width: right - left,
      height: 16,
      color: SHADE,
    });
    y -= 10;
    text('Data', cols.date, 8.5, bold, MUTED);
    text('Descrição', cols.desc, 8.5, bold, MUTED);
    text('Situação', cols.status, 8.5, bold, MUTED);
    textRight('Valor', cols.value, 8.5, bold, MUTED);
    y -= 16;

    const sorted = [...items].sort((a, b) =>
      a.occurredAt.localeCompare(b.occurredAt)
    );
    if (!sorted.length) {
      text('Nenhuma retirada no mês.', cols.date, 9.5, regular, MUTED);
      y -= 15;
    }
    for (const item of sorted) {
      ensure(16);
      const muted = !countsInTotal(item);
      const color = muted ? MUTED : INK;
      text(dateBr(item.occurredAt), cols.date, 9, regular, color);
      const desc = item.counterparty
        ? `${item.description} — ${item.counterparty}`
        : item.description;
      page.drawText(fit(desc, cols.status - cols.desc - 10, 9), {
        x: cols.desc,
        y,
        size: 9,
        font: regular,
        color,
      });
      text(
        STATUS_LABEL[item.status] ?? item.status,
        cols.status,
        9,
        regular,
        color
      );
      textRight(brl(withdrawalCents(item)), cols.value, 9, regular, color);
      y -= 6;
      rule(SHADE);
      y -= 10;
    }
    const subtotal = totals.find(row => row.company === company)?.cents ?? 0;
    ensure(20);
    y -= 2;
    text(`Total ${COMPANY_NAME[company]}`, cols.desc, 9.5, bold);
    textRight(brl(subtotal), cols.value, 9.5, bold);
    y -= 28;
  }

  ensure(30);
  text(
    'Só retiradas concluídas entram nos totais. Pendentes, canceladas ou com falha aparecem em cinza.',
    left,
    8,
    regular,
    MUTED
  );

  const pages = pdf.getPages();
  pages.forEach((current, index) => {
    const label = `Página ${index + 1} de ${pages.length}`;
    current.drawText(label, {
      x: right - regular.widthOfTextAtSize(label, 8),
      y: PAGE.margin - 14,
      size: 8,
      font: regular,
      color: MUTED,
    });
  });

  return Buffer.from(await pdf.save());
}
