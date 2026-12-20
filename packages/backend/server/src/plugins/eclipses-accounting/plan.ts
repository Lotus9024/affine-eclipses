/**
 * EclipSes: regras puras da emissão de NFS-e da contabilidade geral (sem banco nem rede). Porte do
 * `domain/nfse-issue-plan.ts` da EclipSe MM (modo "Notas em conjunto"), agora com os itens
 * faturáveis vindos das três empresas pelo contrato `/internal/emitter/v1/billable`:
 *
 * - MM e Pay (código 100501) somam na mesma nota por pessoa (`groupKey`, o Discord quando houver);
 *   a TradeS (172501) sai em notas próprias, com o mesmo agrupamento.
 * - Tomador da pessoa: o da Pay (KYC aprovado) quando houver; senão o documento mais frequente nos
 *   itens da pessoa (no empate, o primeiro visto); sem CPF/CNPJ válido, a nota única sem tomador.
 * - Itens já faturados (`invoiced`) não entram, mas ainda contam para descobrir o documento.
 */

import type { NfseEnvironment } from './nfse/environment';

/** Empresas da contabilidade geral (saldos, transações e PDF de retiradas de sócio). */
export type Company = 'MM' | 'PAY' | 'TRADES' | 'ROVIOLET';
export const COMPANIES: readonly Company[] = [
  'MM',
  'PAY',
  'TRADES',
  'ROVIOLET',
];

/**
 * Empresas que emitem NFS-e pelo AFFiNE. A RoViolet não emite: não tem `billable`, `claims`,
 * `invoices` nem `dps-floors` e fica fora de todo o fluxo de notas.
 */
export type NoteCompany = Exclude<Company, 'ROVIOLET'>;
export const NOTE_COMPANIES: readonly NoteCompany[] = ['MM', 'PAY', 'TRADES'];

/**
 * Empresas que recebem na conta AbacatePay compartilhada (a da EclipSePay LTDA). Só elas entram no
 * "Caixa total", no saldo somado e na diferença "sem dono" (saldo real da conta − soma dos saldos
 * delas), e por isso são obrigatórias: sem URL/segredo ou sem resposta, o total sai marcado como
 * parcial e o PDF de retiradas não é gerado.
 *
 * Empresa fora desta lista (a RoViolet, até o dono confirmar em que conta ela recebe) aparece à
 * parte, com o próprio caixa, e é opcional: sem URL/segredo fica desligada (não aparece nos saldos,
 * nas transações nem no PDF, e não é erro). Configurada, vale a mesma regra das outras: se não
 * responder, aparece o erro e o PDF não sai.
 *
 * Para a RoViolet passar a contar na conta compartilhada, basta acrescentar `'ROVIOLET'` aqui (com
 * a URL e o segredo dela já cadastrados).
 */
export const ABACATE_SHARED_COMPANIES: readonly Company[] = [
  'MM',
  'PAY',
  'TRADES',
];

export interface Taker {
  document: string;
  name: string;
}

/**
 * Menor número de DPS que o emissor pode usar. Na série 2 de produção as DPS 1 a 1586 foram usadas
 * fora do bot da MM (emissor local de outubro/2026; a 1586 é uma nota avulsa).
 */
export const PRODUCTION_SERIE2_FIRST_FREE_DPS = 1587;

export function dpsNumberFloor(environment: NfseEnvironment, serie: number) {
  return environment === 'PRODUCAO' && serie === 2
    ? PRODUCTION_SERIE2_FIRST_FREE_DPS
    : 1;
}

function digits(value: string): string {
  return value.replace(/\D/g, '');
}

export function isValidCpf(value: string): boolean {
  const cpf = digits(value);
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const check = (length: number) => {
    let sum = 0;
    for (let index = 0; index < length; index += 1) {
      sum += Number(cpf[index]) * (length + 1 - index);
    }
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(cpf[9]) && check(10) === Number(cpf[10]);
}

export function isValidCnpj(value: string): boolean {
  const cnpj = digits(value);
  if (!/^\d{14}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
  const check = (length: number) => {
    const weights =
      length === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce(
      (total, weight, index) => total + weight * Number(cnpj[index]),
      0
    );
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === Number(cnpj[12]) && check(13) === Number(cnpj[13]);
}

/** Documento do tomador só quando é CPF ou CNPJ válido e sem máscara da provedora. */
export function validTaker(
  name: string | null | undefined,
  document: string | null | undefined
): Taker | null {
  if (!name?.trim() || !document || document.includes('*')) return null;
  const clean = digits(document);
  return isValidCpf(clean) || isValidCnpj(clean)
    ? { document: clean, name: name.trim() }
    : null;
}

/** Mês `AAAA-MM` em relação ao mês atual de Brasília. */
export function monthStatus(
  month: string,
  now: Date
): 'FUTURE' | 'CURRENT' | 'CLOSED' {
  const current = new Date(now.getTime() - 3 * 3_600_000)
    .toISOString()
    .slice(0, 7);
  if (month > current) return 'FUTURE';
  return month === current ? 'CURRENT' : 'CLOSED';
}

export function isMonth(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  return !!match && Number(match[2]) >= 1 && Number(match[2]) <= 12;
}

/** Competência da nota mensal: o último dia do mês, como no emissor da MM. */
export function lastDayOfMonth(month: string): string {
  const [year, index] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, index, 0)).toISOString().slice(0, 10);
}

/**
 * Discriminação da nota mensal. `operations` é o total; com operações da Pay, diz quantas são de
 * cada lado (texto igual ao do emissor da MM).
 */
export function groupedDescription(
  base: string,
  operations: number,
  month: string,
  payOperations = 0
): string {
  const [year, index] = month.split('-');
  const text = `${base} - ${operations} operação(ões) em ${index}/${year}`;
  if (payOperations <= 0) return text;
  return `${text} (${operations - payOperations} na EclipSe MM e ${payOperations} na EclipSePay)`;
}

/** Item faturável de uma empresa (`GET /internal/emitter/v1/billable`), já com o tomador validado. */
export interface BillableItem {
  company: NoteCompany;
  itemId: string;
  occurredAt: string;
  feeCents: number;
  groupKey: string;
  taker: Taker | null;
  /** Já faturado na empresa ou ligado a uma nota viva deste emissor. */
  invoiced: boolean;
}

export interface PlannedItem {
  company: NoteCompany;
  itemId: string;
  feeCents: number;
  occurredAt: string;
}

export interface PlannedNote {
  /** CPF/CNPJ do tomador ou `SEM_DOCUMENTO`. */
  key: string;
  taker: Taker | null;
  serviceCode: string;
  amountCents: number;
  operations: number;
  companyCents: Record<NoteCompany, number>;
  companyOperations: Record<NoteCompany, number>;
  /** Pessoas (`groupKey`) cujas taxas entram na nota. */
  groupKeys: string[];
  items: PlannedItem[];
}

export interface PlanPreview {
  notes: number;
  totalCents: number;
  /** Notas que saem sem tomador identificado. */
  withoutTaker: number;
  /** Pessoas cuja taxa vai para a nota sem tomador. */
  clientsWithoutTaker: number;
  /** Itens que recebem nota neste pedido. */
  items: number;
  /** Itens que já têm nota (na empresa ou num pedido deste emissor). */
  skippedInvoiced: number;
  companyCents: Record<NoteCompany, number>;
  companyItems: Record<NoteCompany, number>;
}

const zeroByCompany = (): Record<NoteCompany, number> => ({
  MM: 0,
  PAY: 0,
  TRADES: 0,
});

export function emptyPreview(): PlanPreview {
  return {
    notes: 0,
    totalCents: 0,
    withoutTaker: 0,
    clientsWithoutTaker: 0,
    items: 0,
    skippedInvoiced: 0,
    companyCents: zeroByCompany(),
    companyItems: zeroByCompany(),
  };
}

/** Soma de prévias (MM+Pay e TradeS saem de planos separados). */
export function mergePreviews(...previews: PlanPreview[]): PlanPreview {
  const total = emptyPreview();
  for (const preview of previews) {
    total.notes += preview.notes;
    total.totalCents += preview.totalCents;
    total.withoutTaker += preview.withoutTaker;
    total.clientsWithoutTaker += preview.clientsWithoutTaker;
    total.items += preview.items;
    total.skippedInvoiced += preview.skippedInvoiced;
    for (const company of NOTE_COMPANIES) {
      total.companyCents[company] += preview.companyCents[company];
      total.companyItems[company] += preview.companyItems[company];
    }
  }
  return total;
}

/**
 * Agrupa os itens do mês por tomador (`planGrouped` da MM). A pessoa é o `groupKey`; o tomador da
 * pessoa é o da Pay (KYC) quando houver, senão o documento mais frequente nos itens dela; pessoas
 * com o mesmo documento somam na mesma nota; sem documento, a nota única `SEM_DOCUMENTO`.
 */
export function planGrouped(
  items: readonly BillableItem[],
  serviceCode: string
): { preview: PlanPreview; notes: PlannedNote[] } {
  interface Person {
    groupKey: string;
    docs: Map<string, { name: string; count: number }>;
    kyc: Taker | null;
    cents: Record<NoteCompany, number>;
    operations: Record<NoteCompany, number>;
    items: PlannedItem[];
  }
  const people = new Map<string, Person>();
  const person = (groupKey: string) => {
    let found = people.get(groupKey);
    if (!found) {
      found = {
        groupKey,
        docs: new Map(),
        kyc: null,
        cents: zeroByCompany(),
        operations: zeroByCompany(),
        items: [],
      };
      people.set(groupKey, found);
    }
    return found;
  };
  const preview = emptyPreview();
  for (const item of items) {
    const target = person(item.groupKey);
    if (item.taker) {
      if (item.company === 'PAY') target.kyc ??= item.taker;
      else {
        const entry = target.docs.get(item.taker.document) ?? {
          name: item.taker.name,
          count: 0,
        };
        entry.count += 1;
        target.docs.set(item.taker.document, entry);
      }
    }
    if (item.feeCents <= 0) continue;
    if (item.invoiced) {
      preview.skippedInvoiced += 1;
      continue;
    }
    preview.items += 1;
    target.cents[item.company] += item.feeCents;
    target.operations[item.company] += 1;
    target.items.push({
      company: item.company,
      itemId: item.itemId,
      feeCents: item.feeCents,
      occurredAt: item.occurredAt,
    });
  }
  const emptyNote = (key: string, taker: Taker | null): PlannedNote => ({
    key,
    taker,
    serviceCode,
    amountCents: 0,
    operations: 0,
    companyCents: zeroByCompany(),
    companyOperations: zeroByCompany(),
    groupKeys: [],
    items: [],
  });
  const byDocument = new Map<string, PlannedNote>();
  const withoutDocument = emptyNote('SEM_DOCUMENTO', null);
  let peopleWithoutDocument = 0;
  for (const item of people.values()) {
    if (item.items.length === 0) continue;
    let best: Taker | null = item.kyc;
    if (!best) {
      let bestCount = 0;
      for (const [document, entry] of item.docs) {
        if (entry.count > bestCount) {
          best = { document, name: entry.name };
          bestCount = entry.count;
        }
      }
    }
    let target = withoutDocument;
    if (best) {
      target = byDocument.get(best.document) ?? emptyNote(best.document, best);
      byDocument.set(best.document, target);
    } else {
      peopleWithoutDocument += 1;
    }
    for (const company of NOTE_COMPANIES) {
      target.companyCents[company] += item.cents[company];
      target.companyOperations[company] += item.operations[company];
      target.amountCents += item.cents[company];
      target.operations += item.operations[company];
    }
    target.groupKeys.push(item.groupKey);
    target.items.push(...item.items);
  }
  const notes = [...byDocument.values()].sort(
    (a, b) => b.amountCents - a.amountCents
  );
  if (withoutDocument.amountCents > 0) {
    notes.push(withoutDocument);
    preview.withoutTaker = 1;
    preview.clientsWithoutTaker = peopleWithoutDocument;
  }
  preview.notes = notes.length;
  for (const note of notes) {
    preview.totalCents += note.amountCents;
    for (const company of NOTE_COMPANIES) {
      preview.companyCents[company] += note.companyCents[company];
      preview.companyItems[company] += note.companyOperations[company];
    }
  }
  return { preview, notes };
}

/** Mesmo item da mesma empresa só uma vez (a empresa não deve repetir, mas a nota não pode). */
export function uniqueItems(items: readonly BillableItem[]): BillableItem[] {
  const seen = new Set<string>();
  return items.filter(item => {
    const key = `${item.company}:${item.itemId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Discriminação da nota: MM+Pay no texto da MM; só TradeS, o texto da TradeS. */
export function noteDescription(
  note: {
    operations: number;
    month: string;
    companyOperations: Record<NoteCompany, number>;
  },
  settings: { serviceDescription: string; tradesServiceDescription: string }
): string {
  const trades = note.companyOperations.TRADES ?? 0;
  if (trades > 0 && trades === note.operations)
    return groupedDescription(
      settings.tradesServiceDescription,
      note.operations,
      note.month
    );
  return groupedDescription(
    settings.serviceDescription,
    note.operations,
    note.month,
    note.companyOperations.PAY ?? 0
  );
}
