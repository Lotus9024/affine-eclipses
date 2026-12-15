// EclipSes: junção das transações das empresas numa lista só, com cursor combinado (puro).
import type { EmitterTransaction } from './emitter-client';
import type { Company } from './plan';

export type CompanyCursor = { c: string | null; s: number; d: boolean };
export type MergedCursor = Partial<Record<Company, CompanyCursor>>;

export function encodeCursor(value: MergedCursor): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

export function decodeCursor(value: string | undefined): MergedCursor | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8')
    ) as MergedCursor;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Junta páginas de várias empresas em ordem decrescente de `occurredAt`. Cada empresa tem seu
 * cursor opaco; o cursor combinado guarda, por empresa, o cursor da página atual e quantos itens
 * dela já saíram (`s`). Só sai item que não pode ser ultrapassado por um item ainda não lido de
 * outra empresa (corte no último item lido de cada empresa que tem mais).
 *
 * Itens da mesma empresa com o mesmo `occurredAt` (a RoViolet data gastos e retiradas ao meio-dia
 * do dia informado) saem na ordem em que a empresa mandou: `s` conta os primeiros itens da página,
 * então a ordem de saída de cada empresa tem que ser a da página, senão um corte no meio do empate
 * repete um item e pula outro.
 */
export function mergePages(
  pages: Array<{
    company: Company;
    state: CompanyCursor;
    items: EmitterTransaction[];
    nextCursor: string | null;
  }>,
  limit: number
): { items: EmitterTransaction[]; next: MergedCursor | null } {
  const available = pages.map(page => ({
    ...page,
    rest: page.items.slice(page.state.s),
  }));
  const time = (item: EmitterTransaction | undefined) =>
    (item && Date.parse(item.occurredAt)) || 0;
  let cutoff = -Infinity;
  for (const page of available) {
    const hasMore = page.nextCursor !== null;
    if (hasMore && page.rest.length > 0)
      cutoff = Math.max(cutoff, time(page.rest[page.rest.length - 1]));
  }
  const merged = available
    .flatMap(page =>
      page.rest.map((item, index) => ({ item, company: page.company, index }))
    )
    .filter(entry => time(entry.item) >= cutoff)
    .sort(
      (a, b) =>
        time(b.item) - time(a.item) ||
        a.company.localeCompare(b.company) ||
        a.index - b.index
    )
    .slice(0, limit);
  const used = new Map<Company, number>();
  for (const entry of merged)
    used.set(entry.company, (used.get(entry.company) ?? 0) + 1);
  const next: MergedCursor = {};
  let more = false;
  for (const page of available) {
    const consumed = page.state.s + (used.get(page.company) ?? 0);
    let state: CompanyCursor;
    if (consumed < page.items.length)
      state = { c: page.state.c, s: consumed, d: false };
    else if (page.nextCursor) state = { c: page.nextCursor, s: 0, d: false };
    else state = { c: null, s: 0, d: true };
    if (!state.d) more = true;
    next[page.company] = state;
  }
  return { items: merged.map(entry => entry.item), next: more ? next : null };
}
