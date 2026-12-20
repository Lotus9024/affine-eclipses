// EclipSes: leituras do painel da contabilidade geral a partir dos clientes das empresas — resumo
// com os totais, transações juntas e retiradas de sócio do mês. Puro (sem Nest nem banco), para os
// testes exercitarem as regras de empresa desligada e de conta compartilhada.
import {
  type EmitterClient,
  EmitterRequestError,
  type EmitterTransaction,
  type SummaryResponse,
} from './emitter-client';
import { ABACATE_SHARED_COMPANIES, COMPANIES, type Company } from './plan';
import { decodeCursor, encodeCursor, mergePages } from './transactions';
import { monthRange } from './withdrawals-pdf';

export type CompanyClients = Record<Company, EmitterClient | null>;

export const COMPANY_LABEL: Record<Company, string> = {
  MM: 'EclipSe MM',
  PAY: 'EclipSePay',
  TRADES: 'EclipSe TradeS',
  ROVIOLET: 'RoViolet',
};

/** Erro de negócio com código e status HTTP, devolvido ao painel. */
export class AccountingError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
    readonly extra?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AccountingError';
  }
}

const requestError = (error: unknown) =>
  error instanceof EmitterRequestError
    ? (error.code ?? (error.status ? `HTTP_${error.status}` : error.reason))
    : 'UNAVAILABLE';

/**
 * Saldo, caixa e clientes de cada empresa e os totais da conta AbacatePay compartilhada. Só as
 * empresas de `shared` entram no caixa total, no saldo somado e no "sem dono"; as outras aparecem
 * com `sharedAccount: false` (à parte no painel) e, sem URL/segredo, nem aparecem.
 */
export async function readOverview(
  clients: CompanyClients,
  shared: readonly Company[] = ABACATE_SHARED_COMPANIES
) {
  const results = await Promise.all(
    COMPANIES.map(async company => {
      const client = clients[company];
      if (!client)
        return {
          company,
          configured: false,
          summary: null,
          error: 'NOT_CONFIGURED',
        };
      try {
        return {
          company,
          configured: true,
          summary: await client.summary(),
          error: null,
        };
      } catch (error) {
        return {
          company,
          configured: true,
          summary: null as SummaryResponse | null,
          error: requestError(error),
        };
      }
    })
  );
  const companies = results
    // fora da conta compartilhada e sem URL/segredo: empresa desligada, não aparece
    .filter(result => result.configured || shared.includes(result.company))
    .map(result => ({
      company: result.company,
      label: COMPANY_LABEL[result.company],
      configured: result.configured,
      sharedAccount: shared.includes(result.company),
      ok: !!result.summary,
      error: result.error,
      asOf: result.summary?.asOf ?? null,
      saldoCents: result.summary?.abacate.saldoCents ?? null,
      clientesCents: result.summary?.abacate.clientesCents ?? null,
      caixaCents: result.summary?.abacate.caixaCents ?? null,
    }));
  const inAccount = companies.filter(item => item.sharedAccount);
  const complete = inAccount.every(item => item.ok);
  const sum = (key: 'saldoCents' | 'caixaCents') =>
    inAccount.reduce((total, item) => total + (item[key] ?? 0), 0);
  const real =
    results.find(
      result =>
        shared.includes(result.company) &&
        result.summary &&
        typeof result.summary.abacateRealBalanceCents === 'number'
    )?.summary?.abacateRealBalanceCents ?? null;
  return {
    companies,
    complete,
    caixaTotalCents: sum('caixaCents'),
    saldoTotalCents: sum('saldoCents'),
    abacateRealBalanceCents: real,
    // diferença só com todas as empresas da conta lidas: senão ela mistura falta de dado com dinheiro
    semDonoCents: complete && real !== null ? real - sum('saldoCents') : null,
  };
}

/** Transações das empresas pedidas numa lista só, mais novas primeiro, com cursor combinado. */
export async function readTransactions(
  clients: CompanyClients,
  input: {
    companies: Company[];
    kind?: string;
    from?: string;
    to?: string;
    limit: number;
    cursor?: string;
  },
  shared: readonly Company[] = ABACATE_SHARED_COMPANIES
) {
  const decoded = decodeCursor(input.cursor);
  const targets = input.companies.filter(company => {
    if (decoded && !decoded[company]) return false;
    return !decoded?.[company]?.d;
  });
  const errors: Array<{ company: Company; error: string }> = [];
  const pages = await Promise.all(
    targets.map(async company => {
      const state = decoded?.[company] ?? { c: null, s: 0, d: false };
      const client = clients[company];
      if (!client) {
        // fora da conta compartilhada e sem URL/segredo: empresa desligada, não é erro
        if (shared.includes(company))
          errors.push({ company, error: 'NOT_CONFIGURED' });
        return null;
      }
      try {
        const page = await client.transactions({
          from: input.from,
          to: input.to,
          kind: input.kind,
          limit: input.limit,
          cursor: state.c,
        });
        return { company, state, ...page };
      } catch (error) {
        errors.push({ company, error: requestError(error) });
        return null;
      }
    })
  );
  const ok = pages.filter((page): page is NonNullable<typeof page> => !!page);
  const merged = mergePages(ok, input.limit);
  return {
    items: merged.items.map(item => ({
      ...item,
      companyLabel: COMPANY_LABEL[item.company],
    })),
    nextCursor: merged.next ? encodeCursor(merged.next) : null,
    errors,
  };
}

/**
 * Retiradas de sócio do mês de cada empresa, para o PDF. Nunca sai parcial: se uma empresa
 * configurada não responde (ou uma da conta compartilhada está sem URL/segredo), devolve erro em
 * vez de um total errado. Empresa desligada (fora da conta compartilhada, sem URL/segredo) fica de
 * fora da lista.
 */
export async function readWithdrawals(
  clients: CompanyClients,
  month: string,
  options: {
    shared?: readonly Company[];
    warn?: (message: string) => void;
  } = {}
): Promise<Array<{ company: Company; items: EmitterTransaction[] }>> {
  const shared = options.shared ?? ABACATE_SHARED_COMPANIES;
  const range = monthRange(month);
  const companies = await Promise.all(
    COMPANIES.map(async company => {
      const client = clients[company];
      if (!client) {
        if (!shared.includes(company)) return null;
        throw new AccountingError(
          'UNAVAILABLE',
          `${COMPANY_LABEL[company]} não está configurada.`,
          503
        );
      }
      const items: EmitterTransaction[] = [];
      let cursor: string | null = null;
      try {
        for (let page = 0; page < 50; page++) {
          const result = await client.transactions({
            from: range.from,
            to: range.to,
            kind: 'PARTNER_WITHDRAWAL',
            limit: 200,
            cursor,
          });
          items.push(
            ...result.items.filter(item => item.kind === 'PARTNER_WITHDRAWAL')
          );
          cursor = result.nextCursor;
          if (!cursor) break;
        }
      } catch (error) {
        options.warn?.(
          `withdrawals ${company} failed: ${error instanceof EmitterRequestError ? (error.code ?? error.reason) : String(error)}`
        );
        throw new AccountingError(
          'UNAVAILABLE',
          `Sem resposta da ${COMPANY_LABEL[company]}. Tente de novo em instantes.`,
          503
        );
      }
      if (cursor)
        throw new AccountingError(
          'UNAVAILABLE',
          `Retiradas demais na ${COMPANY_LABEL[company]} para um PDF.`,
          503
        );
      return { company, items };
    })
  );
  return companies.filter(
    (entry): entry is NonNullable<typeof entry> => !!entry
  );
}
