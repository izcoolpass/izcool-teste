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

/** The client a staff profile may see its own numbers of: a school role → its school, a store owner → its store. */
export function ownScope(profile: { kind: string; role?: string; schoolId?: string | null; partnerId?: string | null }): StatisticsScope | null {
  if (profile.kind !== "role") return null;
  if ((profile.role === "school_admin" || profile.role === "school_staff") && profile.schoolId) return { kind: "escola", id: profile.schoolId };
  if (profile.role === "partner_owner" && profile.partnerId) return { kind: "loja", id: profile.partnerId };
  return null;
}

/** Weekday names for `rhythm.byWeekday` (ISO order) and the 3-hour band labels for `rhythm.byBand`. */
export const WEEKDAYS = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"] as const;
export const HOUR_BANDS = Array.from({ length: 8 }, (_, i) => `${String(i * 3).padStart(2, "0")}h–${String(i * 3 + 3).padStart(2, "0")}h`);

/** A pause length in words (D142): days from 1 day up, hours below, "menos de 1 hora" under an hour. */
export function pauseDuration(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  if (days >= 1) return days === 1 ? "1 dia" : `${days} dias`;
  const hours = Math.floor(seconds / 3_600);
  if (hours >= 1) return hours === 1 ? "1 hora" : `${hours} horas`;
  return "menos de 1 hora";
}

/** Change against the previous period as a ratio (0.25 = +25%); null when there is nothing to compare with. */
export function growth(current: number, previous: number): number | null {
  return previous > 0 ? (current - previous) / previous : null;
}
