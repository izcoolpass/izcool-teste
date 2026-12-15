import { audienceGroupOf } from "@/shared/domain/audience";
import type { OfflineMember, OfflineOffer, OfflineSnapshot, OfflineSyncSummary } from "../application/offline";
import { parseCounterInput } from "../domain/identifier";
import { normaliseOfflineCode, OFFLINE_MAX_PENDING, syncTokenFresh } from "../domain/offline";

/**
 * D156 — the device-side rules of the offline counter, pure so they are unit-tested: hashing and lookup of a typed
 * code, the offers that fit a member, the pending limits, and the sync summary. No storage and no React here.
 */

/** One use registered without internet; the code is kept only until the server has decided it. It carries the proof of the list it was registered under. */
export interface PendingUse {
  clientId: string;
  code: string;
  benefitId: string;
  at: string;
  purchaseCents?: number;
  staffId: string;
  syncToken: string;
  issuedAt: string;
  /** The list's `shiftEndsAt`, exactly as received (part of what the server checks). */
  shiftEndsAt: string;
}

/** The body of `offlineSyncAction`: one list's token, its `issuedAt` and attendant exactly as received, and the uses made under it. */
export interface SyncBatch {
  syncToken: string;
  issuedAt: string;
  shiftEndsAt: string;
  staffId: string;
  items: Array<Omit<PendingUse, "staffId" | "syncToken" | "issuedAt" | "shiftEndsAt">>;
}

/** The queue as one batch per list (token): the server checks each use against the list it was registered under. Oldest list first. */
export function groupByToken(pending: readonly PendingUse[]): SyncBatch[] {
  const batches = new Map<string, SyncBatch>();
  for (const { syncToken, issuedAt, shiftEndsAt, staffId, ...item } of pending) {
    const batch = batches.get(syncToken) ?? { syncToken, issuedAt, shiftEndsAt, staffId, items: [] };
    batch.items.push(item);
    batches.set(syncToken, batch);
  }
  return [...batches.values()].sort((a, b) => Date.parse(a.issuedAt) - Date.parse(b.issuedAt));
}

/** Pending uses whose list passed its 24 h: the server would refuse the token, so they cannot be sent any more. */
export function splitExpired(pending: readonly PendingUse[], nowMs: number): { valid: PendingUse[]; expired: PendingUse[] } {
  const isValid = (p: PendingUse) => syncTokenFresh(Date.parse(p.issuedAt), nowMs);
  return { valid: pending.filter(isValid), expired: pending.filter((p) => !isValid(p)) };
}

export const removeBatch = (pending: readonly PendingUse[], batch: Pick<SyncBatch, "syncToken">): PendingUse[] => pending.filter((p) => p.syncToken !== batch.syncToken);

/** Several batches' answers as one summary. */
export const mergeSummaries = (parts: readonly OfflineSyncSummary[]): OfflineSyncSummary => ({
  results: parts.flatMap((p) => p.results), approved: parts.reduce((n, p) => n + p.approved, 0), refused: parts.reduce((n, p) => n + p.refused, 0),
});

export const GONE_TEXT = "Os usos pendentes não puderam ser enviados: o turno ou o aparelho não vale mais. Avise o responsável pela loja.";
export const expiredText = (n: number): string => `${n} ${n === 1 ? "uso pendente venceu" : "usos pendentes venceram"} (mais de 24 h) e não ${n === 1 ? "pode" : "podem"} ser enviados. Avise o responsável pela loja.`;

export function base64UrlToBytes(text: string): Uint8Array<ArrayBuffer> {
  const std = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(std + "=".repeat((4 - (std.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** base64url(HMAC-SHA256(key, code)): the same digest the server puts in `members[].h`. */
export async function hashCode(snapshotKey: string, code: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", base64UrlToBytes(snapshotKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(code))));
}

/** Offers of the member's school that fit its group (D167). */
export function offersFor(snapshot: Pick<OfflineSnapshot, "offers">, member: Pick<OfflineMember, "k" | "d" | "s">): OfflineOffer[] {
  const group = audienceGroupOf(member.d ? "dependent" : member.k, member.k);
  // A list downloaded before D167 holds the old word; it expires in 24 h and the server decides every use anyway.
  const fits = (audience: unknown) => (Array.isArray(audience) ? audience.includes(group) : audience === "todos" || group.endsWith(String(audience)));
  return snapshot.offers.filter((o) => o.schoolRef === member.s && fits(o.audience));
}

export type OfflineLookup =
  | { kind: "needs_internet" }
  | { kind: "invalid" }
  | { kind: "not_found" }
  | { kind: "found"; code: string; member: OfflineMember; offers: OfflineOffer[] };

/** What was typed, against the list: a CPF needs the internet, anything unreadable is invalid, then the hash decides. */
export async function lookupOffline(snapshot: OfflineSnapshot, raw: string): Promise<OfflineLookup> {
  const code = normaliseOfflineCode(raw);
  if (code === null) return parseCounterInput(raw)?.kind === "cpf" ? { kind: "needs_internet" } : { kind: "invalid" };
  const h = await hashCode(snapshot.snapshotKey, code);
  const member = snapshot.members.find((m) => m.h === h);
  return member ? { kind: "found", code, member, offers: offersFor(snapshot, member) } : { kind: "not_found" };
}

/** The instant the device must stop trusting its list: the list's own expiry or the end of the shift, whichever comes first. */
export const usableUntil = (s: Pick<OfflineSnapshot, "expiresAt" | "shiftEndsAt">): number => Math.min(Date.parse(s.expiresAt), Date.parse(s.shiftEndsAt));

export const timeLeftMs = (s: Pick<OfflineSnapshot, "expiresAt" | "shiftEndsAt">, nowMs: number): number => Math.max(0, usableUntil(s) - nowMs);

export const isExpired = (s: Pick<OfflineSnapshot, "expiresAt" | "shiftEndsAt">, nowMs: number): boolean => nowMs >= usableUntil(s);

/** Whether one more pending use may be registered now. */
export function canRegister(s: Pick<OfflineSnapshot, "expiresAt" | "shiftEndsAt">, pendingCount: number, nowMs: number): boolean {
  return !isExpired(s, nowMs) && pendingCount < OFFLINE_MAX_PENDING;
}

/** "3 h 20 min", "12 min", "menos de 1 min". */
export function formatTimeLeft(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "menos de 1 min";
  const h = Math.floor(minutes / 60);
  return h === 0 ? `${minutes} min` : `${h} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
}

/** Drops from the queue every item the server answered (approved or refused); unanswered ones stay. */
export function removeAnswered(pending: readonly PendingUse[], summary: Pick<OfflineSyncSummary, "results">): PendingUse[] {
  const answered = new Set(summary.results.map((r) => r.clientId));
  return pending.filter((p) => !answered.has(p.clientId));
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "3 aprovados, 1 recusado: carteirinha suspensa". */
export function syncSummaryText(summary: OfflineSyncSummary): string {
  const reasons = [...new Set(summary.results.filter((r) => r.result === "refused" && r.message).map((r) => r.message))];
  const head = [plural(summary.approved, "aprovado", "aprovados"), plural(summary.refused, "recusado", "recusados")].join(", ");
  return reasons.length ? `${head}: ${reasons.join("; ")}` : head;
}
