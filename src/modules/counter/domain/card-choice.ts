/** D140 — the chooser lists cards with something usable first; the rest keep the server's order. */
export type ChoosableCard = { problems: readonly unknown[]; offers: readonly { verdict: { ok: boolean } }[] };

export const usableOffers = (card: ChoosableCard) => card.offers.filter((o) => o.verdict.ok).length;

export const withPendency = (card: ChoosableCard) => card.problems.length > 0;

/** Stable sort: usable (no problems and at least one offer that works now) before the others. */
export function chooserOrder<T extends ChoosableCard>(cards: readonly T[]): T[] {
  const score = (c: T) => (!withPendency(c) && usableOffers(c) > 0 ? 0 : 1);
  return cards.map((c, i) => ({ c, i })).sort((a, b) => score(a.c) - score(b.c) || a.i - b.i).map((x) => x.c);
}
