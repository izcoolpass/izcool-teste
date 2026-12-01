import type { Refused } from "../application/ports";

/** The Postgres error behind a failed statement (Drizzle wraps driver errors; the cause is the real one). */
export function pgErrorOf(error: unknown): { code?: string; hint?: string; message?: string } {
  return ((error as { cause?: unknown })?.cause ?? error) as { code?: string; hint?: string; message?: string };
}

const HINTS: Record<string, Refused["refused"]> = {
  monthly_promo_cap: "monthly_cap",
  flash_in_past: "flash_in_past",
  flash_too_long: "flash_too_long",
  event_in_past: "event_in_past",
  event_too_long: "event_too_long",
  offer_limit_fixed: "offer_limit_fixed",
  offer_type_fixed: "offer_type_fixed",
};

/** A rule the benefits trigger raised (SQLSTATE P0001 + hint) → what the use case answers; null for anything else. */
export function refusalOf(error: unknown): Refused | null {
  const e = pgErrorOf(error);
  if (e.code !== "P0001" || !e.hint || !Object.hasOwn(HINTS, e.hint)) return null;
  const refused = HINTS[e.hint]!;
  if (refused !== "monthly_cap") return { refused };
  const cap = Number(/\((\d+)\)/.exec(e.message ?? "")?.[1]);
  return Number.isInteger(cap) && cap > 0 ? { refused, cap } : { refused };
}
