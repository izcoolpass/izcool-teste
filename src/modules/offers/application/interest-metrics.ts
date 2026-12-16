import type { MetricHit } from "@/shared/domain/metrics";

/** Shorter searches are someone still typing. */
const MIN_QUERY = 3;

/** D174 — interest in the offers, one per person and day. The text of a search is never kept: it may hold a name or a CPF. */
export function searchHits(viewer: { accountId: string; schoolId: string }, search: { q: string; category: string }, found: number, categories: readonly { id: string }[]): MetricHit[] {
  const base = { schoolId: viewer.schoolId };
  const hits: MetricHit[] = [];
  if (search.q.length >= MIN_QUERY) {
    hits.push({ ...base, metric: "busca.pessoas", once: viewer.accountId });
    if (found === 0 && search.category === "") hits.push({ ...base, metric: "busca.sem_resultado", once: viewer.accountId });
  }
  if (categories.some((c) => c.id === search.category)) {
    hits.push({ ...base, metric: "busca.categorias", details: { categoria: search.category }, once: `${viewer.accountId}|${search.category}` });
  }
  return hits;
}

export const openedHit = (accountId: string, benefitId: string): MetricHit => ({ metric: "ofertas.abertas", benefitId, once: `${accountId}|${benefitId}` });
