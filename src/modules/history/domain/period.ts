import { z } from "zod";

/** The longest range one screen or export may cover, counting both end days. */
export const MAX_RANGE_DAYS = 366;
/** What the store history shows when no range is chosen: today and the 29 days before it. */
export const DEFAULT_RANGE_DAYS = 30;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** Parses "2026-11-15" strictly (a real calendar day) into UTC midnight, or null. */
function dayStart(value: string | undefined): number | null {
  if (!value || !ISO_DAY.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value ? null : ms;
}

const isoOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Today's calendar day in `timeZone`, as "YYYY-MM-DD". */
export function todayIn(timeZone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export interface Period {
  /** First and last day, both inclusive, as calendar days. SQL turns them into instants in the time zone. */
  from: string;
  to: string;
  timeZone: string;
  /** True when what was asked for was missing or unusable and the default range is shown instead. */
  fellBack: boolean;
}

/**
 * The range of a history screen: `de` and `ate` as calendar days. Missing, malformed, reversed or
 * longer than {@link MAX_RANGE_DAYS} falls back to the last {@link DEFAULT_RANGE_DAYS} days, and says so.
 */
export function parsePeriod(raw: { de?: string | undefined; ate?: string | undefined }, today: string, timeZone: string): Period {
  const todayMs = dayStart(today);
  if (todayMs === null) throw new Error("today must be a calendar day");
  const fallback = { from: isoOf(todayMs - (DEFAULT_RANGE_DAYS - 1) * DAY_MS), to: today, timeZone };
  const asked = raw.de !== undefined || raw.ate !== undefined;
  if (!asked) return { ...fallback, fellBack: false };
  const from = dayStart(raw.de);
  const to = dayStart(raw.ate);
  if (from === null || to === null || from > to || (to - from) / DAY_MS + 1 > MAX_RANGE_DAYS) return { ...fallback, fellBack: true };
  return { from: isoOf(from), to: isoOf(to), timeZone, fellBack: false };
}

export const PAGE_SIZE_MEMBER = 20;
export const PAGE_SIZE_STORE = 50;

const pageNumber = z.coerce.number().int().min(1).max(100_000).catch(1);

/** Query string of the member history. */
export const memberHistoryQuery = z.object({ pagina: pageNumber });

/** Query string of the store history and its export (`de`/`ate` are read by {@link parsePeriod}). */
export const storeHistoryQuery = z.object({
  de: z.string().max(10).optional().catch(undefined),
  ate: z.string().max(10).optional().catch(undefined),
  situacao: z.enum(["approved", "cancelled", "offline_invalidated"]).optional().catch(undefined),
  pagina: pageNumber,
});

export type StoreHistoryQuery = z.infer<typeof storeHistoryQuery>;

/** "2026-11-15" → "15/11/2026". */
export const dayLabel = (iso: string): string => iso.split("-").reverse().join("/");

/** Next.js hands search params as strings or arrays: the first value of each is the one that counts. */
export function firstValues(params: Record<string, string | string[] | undefined>): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(params).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]));
}
