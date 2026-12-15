import type { AudienceGroup } from "@/shared/domain/audience";
import { formatWait, RATE_LIMITS } from "@/modules/security";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { z } from "zod";
import { normaliseOfflineCode, OFFLINE_MAX_PENDING, OFFLINE_SNAPSHOT_TTL_MS, offlineAtAccepted, offlineReasonText, refusalSummary, shiftEndsAt as shiftEndsAtOf, syncTokenFresh, type OfflineRefusal } from "../domain/offline";
import { eventWho } from "./origin";
import { device, liveShift } from "./counter";
import type { DeviceActor, OfflineData, OfflineDeps, OfflineItemResult, OfflineUse } from "./ports";

/** What the device keeps: no CPF, no full name, no photo, no member id (D156). */
export interface OfflineMember {
  /** base64url(HMAC-SHA256(snapshotKey, normalised member code)). */
  h: string;
  /** First name only. */
  n: string;
  /** Audience kind; a dependent takes its holder's. */
  k: "student" | "employee";
  /** Set only for a dependent (D167). */
  d?: true;
  /** ISO date or null. */
  v: string | null;
  /** Index into `schools`: which school's offers apply (the offers of the store differ per school). */
  s: number;
}

export interface OfflineOffer {
  benefitId: string;
  title: string;
  offerType: string;
  discountText: string;
  rulesText: string;
  audience: AudienceGroup[];
  /** Same index as `OfflineMember.s`. */
  schoolRef: number;
}

export interface OfflineSnapshot {
  disabled: false;
  snapshotKey: string;
  /** Server-signed proof for the sync: send it back with `issuedAt`, `shiftEndsAt` and `attendant.id` (as `staffId`) in every batch registered under this list. */
  syncToken: string;
  issuedAt: string;
  expiresAt: string;
  shiftEndsAt: string;
  attendant: { id: string; name: string };
  members: OfflineMember[];
  offers: OfflineOffer[];
}

export type OfflineSnapshotView = { disabled: true } | OfflineSnapshot;

/** Pure shaping of the server's read into the wire snapshot: this is the only place a member becomes `{h, n, k, v, s}`. */
export function shapeSnapshot(deps: Pick<OfflineDeps, "hashCode">, data: OfflineData, key: string): Pick<OfflineSnapshot, "members" | "offers"> {
  const refs = new Map<string, number>();
  const ref = (schoolId: string) => refs.get(schoolId) ?? (refs.set(schoolId, refs.size), refs.size - 1);
  return {
    members: data.cards.map((c) => ({ h: deps.hashCode(key, c.code), n: c.firstName, k: c.kind, ...(c.dependent ? { d: true as const } : {}), v: c.validUntil, s: ref(c.schoolId) })),
    offers: data.offers.map((o) => ({
      benefitId: o.benefitId, title: o.title, offerType: o.offerType, discountText: o.discountText, rulesText: o.rulesText, audience: o.audience, schoolRef: ref(o.schoolId),
    })),
  };
}

/**
 * The list for the device, for an attendant with a live shift on a released device. `{ disabled: true }` when the
 * store's offline mode is off (or the store is not active): the client wipes everything. Fetching it is an action, so it
 * extends the shift like every other one; the shift still ends 30 minutes after the last action and 12 hours after the PIN,
 * so a device that stays offline past the idle limit has to type the PIN again once it is back online.
 */
export async function getOfflineSnapshot(deps: OfflineDeps, actor: Parameters<typeof device>[0]): Promise<Result<OfflineSnapshotView>> {
  const d = device(actor);
  if (!d || !("deviceId" in d)) return fail("FORBIDDEN", { message: "O modo offline só vale no aparelho da loja." });
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.offlineSnapshotDevice, key: d.deviceId }]);
  if (!verdict.allowed) return fail("RATE_LIMITED", { message: `Muitas atualizações da lista. Aguarde ${formatWait(verdict.retryAfterSeconds)}.`, retryAfterSeconds: verdict.retryAfterSeconds });
  const live = await liveShift(deps, d);
  if (!live) return fail("UNAUTHENTICATED", { message: "O turno acabou. Digite o PIN para continuar." });
  const data = await deps.offline.snapshotData(d);
  if (!data) return ok({ disabled: true });
  const now = deps.now();
  await deps.shifts.write({ ...live.shift, lastAt: now });
  const snapshotKey = deps.newSnapshotKey();
  const issuedAt = new Date(now).toISOString();
  const shiftEndsAt = new Date(shiftEndsAtOf(live.shift)).toISOString();
  return ok({
    disabled: false,
    snapshotKey,
    syncToken: deps.signSyncToken(d.deviceId, live.attendant.id, issuedAt, shiftEndsAt),
    issuedAt,
    expiresAt: new Date(now + OFFLINE_SNAPSHOT_TTL_MS).toISOString(),
    shiftEndsAt,
    attendant: { id: live.attendant.id, name: live.attendant.name },
    ...shapeSnapshot(deps, data, snapshotKey),
  });
}

const useInput = z.object({
  clientId: z.uuid(),
  code: z.string().trim().min(1).max(40),
  benefitId: z.uuid(),
  at: z.iso.datetime({ offset: true }),
  purchaseCents: z.number().int().min(0).max(100_000_000).nullish(),
});

export const syncInput = z.object({
  syncToken: z.string().min(10).max(400),
  issuedAt: z.iso.datetime({ offset: true }),
  shiftEndsAt: z.iso.datetime({ offset: true }),
  staffId: z.uuid(),
  items: z.array(useInput).min(1, "Não há usos para sincronizar.").max(OFFLINE_MAX_PENDING, `No máximo ${OFFLINE_MAX_PENDING} usos por vez.`)
    .refine((items) => new Set(items.map((i) => i.clientId)).size === items.length, "Há usos repetidos na lista."),
});

export interface OfflineSyncAnswer {
  clientId: string;
  result: "approved" | "refused";
  reason?: OfflineRefusal;
  /** pt-BR, for the summary on the device; never a name or a CPF. */
  message?: string;
}

export interface OfflineSyncSummary {
  results: OfflineSyncAnswer[];
  approved: number;
  refused: number;
}

const answerOf = (r: OfflineItemResult): OfflineSyncAnswer => ({
  clientId: r.clientId, result: r.result, ...(r.reason ? { reason: r.reason, message: offlineReasonText(r.reason) } : {}),
});

const NO_SYNC = "Esta lista não vale mais neste aparelho. Conecte-se, digite o PIN e atualize a lista.";

/**
 * Decides the pending uses of one batch, authenticated by the released DEVICE plus the server-signed token of the list the
 * uses were registered under (the shift may be over); the token also binds the shift's end, and a use after it is refused. Before ANY card is read the whole batch is refused (UNAUTHENTICATED)
 * unless the token is this device's, this attendant's, issued at that instant and under 24 h old, and the attendant is still
 * an active attendant of this store enrolled on this device. The store's offline flag was checked when the list (and token)
 * was issued: uses registered under a valid token still sync after the flag is turned off; revoking the device or the link
 * stops everything. Items go in chronological order, one transaction each, behind the same anti-scan block as the online
 * lookup; a replayed item answers its first result. Refusals of known cards become ONE notification per school.
 */
export async function syncOfflineUses(deps: OfflineDeps, actor: DeviceActor, raw: unknown): Promise<Result<OfflineSyncSummary>> {
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.offlineSyncDevice, key: actor.deviceId }]);
  if (!verdict.allowed) return fail("RATE_LIMITED", { message: `Muitas sincronizações. Aguarde ${formatWait(verdict.retryAfterSeconds)}.`, retryAfterSeconds: verdict.retryAfterSeconds });
  const parsed = syncInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { syncToken, issuedAt, shiftEndsAt, staffId } = parsed.data;
  const now = deps.now();
  const issued = Date.parse(issuedAt);
  if (!syncTokenFresh(issued, now) || !deps.verifySyncToken(syncToken, actor.deviceId, staffId, issuedAt, shiftEndsAt)) return fail("UNAUTHENTICATED", { message: NO_SYNC });
  const attendant = await deps.store.attendant(actor.partnerId, staffId, actor.deviceId);
  if (!attendant) return fail("UNAUTHENTICATED", { message: NO_SYNC });

  const items: OfflineUse[] = parsed.data.items
    .map((i) => {
      const code = normaliseOfflineCode(i.code);
      return { clientId: i.clientId, code: i.code, benefitId: i.benefitId, at: i.at, purchaseCents: i.purchaseCents ?? null, inputDigest: code ? deps.inputDigest({ kind: "member_code", code }) : null };
    })
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const results: OfflineItemResult[] = [];
  let blocked: { retryAfterSeconds: number; reason: "misses" | "hourly" } | null = null;
  for (const item of items) {
    const outcome = await deps.offline.syncItem(actor, attendant, item, !offlineAtAccepted(Date.parse(item.at), now, issued, Date.parse(shiftEndsAt)));
    if ("blocked" in outcome) {
      blocked = outcome.blocked;
      break;
    }
    results.push(outcome);
  }
  await finish(deps, actor, results);
  if (blocked) {
    await deps.events.record({
      kind: "counter.scan_blocked", severity: "critical", statusCode: 429, partnerId: actor.partnerId, ip: actor.requestIp,
      ...eventWho(actor), metadata: { ...eventWho(actor).metadata, reason: blocked.reason, staff: attendant.id, offline: "true" },
    });
    return fail("RATE_LIMITED", { message: `Muitas consultas sem resultado. Aguarde ${formatWait(blocked.retryAfterSeconds)} ou chame o responsável pela loja.`, retryAfterSeconds: blocked.retryAfterSeconds });
  }
  const approved = results.filter((r) => r.result === "approved").length;
  return ok({ results: results.map(answerOf), approved, refused: results.length - approved });
}

/** The audit row (counts only) and one summary notification per school for what was refused this time. */
async function finish(deps: OfflineDeps, actor: DeviceActor, results: OfflineItemResult[]): Promise<void> {
  if (results.length === 0) return;
  const bySchool = new Map<string, Array<{ code: string; reason: OfflineRefusal }>>();
  for (const r of results) {
    if (r.duplicate || r.result !== "refused" || !r.refusedCard || !r.reason) continue;
    const list = bySchool.get(r.refusedCard.schoolId) ?? [];
    list.push({ code: r.refusedCard.code, reason: r.reason });
    bySchool.set(r.refusedCard.schoolId, list);
  }
  for (const [schoolId, lines] of bySchool) await deps.offline.notifyRefused(actor, schoolId, lines.length, refusalSummary(lines));
  const approved = results.filter((r) => r.result === "approved").length;
  await deps.offline.recordSync(actor, { approved, refused: results.length - approved, duplicates: results.filter((r) => r.duplicate).length });
}
