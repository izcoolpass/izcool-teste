import { z } from "zod";

/** One optional client the statistics screen is narrowed to (D141). */
export const SCOPE_KINDS = ["escola", "loja", "rede"] as const;
export type ScopeKind = (typeof SCOPE_KINDS)[number];
export interface StatisticsScope {
  kind: ScopeKind;
  id: string;
}

/** The first scope parameter that holds a valid uuid; anything else is ignored (the screen then shows every client). */
export function pickScope(raw: Record<string, unknown>): StatisticsScope | null {
  for (const kind of SCOPE_KINDS) {
    const id = z.uuid().safeParse(raw[kind]);
    if (id.success) return { kind, id: id.data };
  }
  return null;
}

/** Change against the previous period as a ratio (0.25 = +25%); null when there is nothing to compare with. */
export function growth(current: number, previous: number): number | null {
  return previous > 0 ? (current - previous) / previous : null;
}
