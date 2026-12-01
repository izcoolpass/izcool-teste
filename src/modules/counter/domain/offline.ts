import { parseCounterInput } from "./identifier";
import { denyText } from "./messages";
import { SHIFT_MAX_MS, type Shift } from "./shift";
import type { DenyReason } from "./verdict";

/**
 * D156 — offline counter mode: the pure rules. The device holds a minimal list (never CPF, full name or photo) and
 * registers pending uses; the server decides each one when the internet is back.
 */

export const OFFLINE_SNAPSHOT_TTL_MS = 24 * 60 * 60_000;
export const OFFLINE_MAX_PENDING = 50;
/** A pending use may be up to 24 h old at sync and up to 5 minutes ahead of the server clock (a slow device clock). */
export const OFFLINE_MAX_AGE_MS = OFFLINE_SNAPSHOT_TTL_MS;
export const OFFLINE_MAX_AHEAD_MS = 5 * 60_000;

/** The code, canonical like the counter reads it (`KNN-7F4K2`); null for a CPF or anything that is not a member code. This is what the device hashes. */
export function normaliseOfflineCode(raw: string): string | null {
  const target = parseCounterInput(raw);
  return target?.kind === "member_code" ? target.code : null;
}

export const firstNameOf = (fullName: string): string => fullName.trim().split(/\s+/)[0] ?? "";

/** When the device may stop trusting its list: the shift's own 12 h ceiling (it cannot be extended offline). */
export const shiftEndsAt = (shift: Pick<Shift, "startedAt">): number => shift.startedAt + SHIFT_MAX_MS;

/**
 * Whether a pending use's instant is inside the window the server accepts: at most 24 h old, at most 5 minutes ahead of the
 * server clock, and inside [issuedAt, min(issuedAt + 24 h, shiftEndsAt)] of the list it was registered under.
 */
export function offlineAtAccepted(atMs: number, nowMs: number, issuedAtMs: number, shiftEndsAtMs: number): boolean {
  return atMs <= shiftEndsAtMs && nowMs - atMs <= OFFLINE_MAX_AGE_MS && atMs - nowMs <= OFFLINE_MAX_AHEAD_MS && atMs >= issuedAtMs && atMs <= issuedAtMs + OFFLINE_SNAPSHOT_TTL_MS;
}

/** The sync token is valid for 24 h after the list was issued. */
export const syncTokenFresh = (issuedAtMs: number, nowMs: number): boolean => nowMs - issuedAtMs <= OFFLINE_SNAPSHOT_TTL_MS && issuedAtMs - nowMs <= OFFLINE_MAX_AHEAD_MS;

/** A refusal at sync: always one of the counter's own reasons. */
export type OfflineRefusal = DenyReason;

/** The reason as the notification says it: lower case, no name, no CPF. */
export function offlineReasonText(reason: OfflineRefusal): string {
  const title = denyText(reason).title;
  return title.charAt(0).toLowerCase() + title.slice(1);
}

/** The ONE notification of a batch for one school: count, then `CODE (motivo)` for each use, cut to the 500 characters a notification holds. */
export function refusalSummary(lines: ReadonlyArray<{ code: string; reason: OfflineRefusal }>): string {
  const text = `${lines.length} uso(s) offline recusado(s): ${lines.map((l) => `${l.code} (${offlineReasonText(l.reason)})`).join(", ")}`;
  return text.length <= 500 ? text : `${text.slice(0, 499)}…`;
}
