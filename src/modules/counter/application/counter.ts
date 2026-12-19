import { formatWait, RATE_LIMITS } from "@/modules/security";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { z } from "zod";
import { parseCounterInput } from "../domain/identifier";
import { lockUntil, refuse } from "../domain/link-refusal";
import { parsePurchase } from "../domain/savings";
import { sameOrigin, shiftLive, type Shift } from "../domain/shift";
import { deviceIdOf, eventWho, originOf } from "./origin";
import { DEFAULT_TIME_ZONE } from "@/shared/domain/time-zone";
import { photoNoticeTargets } from "../domain/photo-notice";
import { triesLeft } from "./tries-left";
import type { Attendant, CancelOutcome, CounterActor, CounterDeps, CounterDevice, DeviceActor, LookupCard, Method, RecentUse, UseResult } from "./ports";
import { confirmHit, lookupHits } from "./refusal-metrics";
import { buildOfferBoard, type OfferBoard } from "./offer-board";

const DEVICE_ONLY = "O balcão só abre no aparelho da loja.";
const NO_SHIFT = "O turno acabou. Digite o PIN para continuar.";

/** A card for the browser: the signed photo link only, never the photo id behind it. */
export type LookupCardView = Omit<LookupCard, "photoId" | "schoolId"> & { photoUrl: string | null };
export type LookupView = { cards: LookupCardView[] };

export const device = (actor: CounterActor): CounterDevice | null => (actor.partnerId ? { ...actor, partnerId: actor.partnerId } : null);

/** The attendant of the live shift, or null. The cookie says who; the database says whether they are still active. */
export async function liveShift(deps: CounterDeps, actor: CounterDevice): Promise<{ shift: Shift; attendant: Attendant } | null> {
  const shift = await deps.shifts.read();
  if (!shift || !sameOrigin(shift.origin, originOf(actor)) || shift.partnerId !== actor.partnerId || !shiftLive(shift, deps.now())) return null;
  const attendant = await deps.store.attendant(actor.partnerId, shift.staffId, deviceIdOf(actor));
  return attendant ? { shift, attendant } : null;
}

/** The shift as the page shows it; reading never extends it (only an action does). */
export async function currentAttendant(deps: CounterDeps, actor: CounterActor): Promise<Attendant | null> {
  const d = device(actor);
  return d ? ((await liveShift(deps, d))?.attendant ?? null) : null;
}

const pinInput = z.object({ pin: z.string().regex(/^\d{4}$/, "O PIN tem 4 números.") });

/**
 * US8.1 — opens a shift with the 4-digit PIN. Only WRONG PINs count (10 in 15 minutes per store): the
 * limiter is read first, so attendants swapping the tablet all day never lock the store out, and a
 * guesser is stopped at ten tries. The PIN never reaches the browser after this, and a wrong one
 * says nothing about which PINs exist.
 */
export async function startShift(deps: CounterDeps, actor: CounterActor, raw: { pin: string }): Promise<Result<{ attendant: string }>> {
  const d = device(actor);
  if (!d) return fail("FORBIDDEN", { message: DEVICE_ONLY });
  if ("deviceId" in d) return startDeviceShift(deps, d, raw);
  const budget = [{ rule: RATE_LIMITS.counterPinPartner, key: d.partnerId }, { rule: RATE_LIMITS.counterPinAccount, key: d.accountId }];
  const open = await deps.limiter.peek(budget, { failClosed: true });
  if (!open.allowed) return fail("RATE_LIMITED", { message: `Muitas tentativas de PIN. Aguarde ${formatWait(open.retryAfterSeconds)}.`, retryAfterSeconds: open.retryAfterSeconds });
  const parsed = pinInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const attendant = await deps.store.attendantByPin(d.partnerId, deps.pinDigest(d.partnerId, parsed.data.pin), null);
  if (!attendant) {
    await deps.limiter.hit(budget, { failClosed: true });
    await deps.events.record({ kind: "counter.pin_failed", severity: "warning", statusCode: 403, partnerId: d.partnerId, ip: d.requestIp, ...eventWho(d) });
    // The failure that fills the budget starts the lockout: security hears about it once, not on every blocked try.
    if (!(await deps.limiter.peek(budget, { failClosed: true })).allowed) {
      await deps.events.record({ kind: "counter.pin_lockout", severity: "critical", statusCode: 429, partnerId: d.partnerId, ip: d.requestIp, ...eventWho(d) });
    }
    return fail("FORBIDDEN", { message: "PIN incorreto.", fields: { pin: ["PIN incorreto."] } });
  }
  const now = deps.now();
  await deps.shifts.write({ origin: originOf(d), partnerId: d.partnerId, staffId: attendant.id, startedAt: now, lastAt: now });
  deps.metrics?.count([{ metric: "balcao.turnos", partnerId: d.partnerId }]);
  return ok({ attendant: attendant.name });
}

/**
 * D139 — the PIN on a released device. ONE budget per device (20 in 15 minutes) and EVERY attempt counts, right or
 * wrong: the hit is atomic and happens before the PIN is read, so parallel tries cannot pass the limit. The attempt
 * that crosses it raises the window's one critical alert (the lock bucket admits one hit per window).
 * D159: a wrong PIN says how many tries are left (from 5 down) and a lock says until when, in the store's time zone.
 */
async function startDeviceShift(deps: CounterDeps, d: CounterDevice & DeviceActor, raw: { pin: string }): Promise<Result<{ attendant: string }>> {
  const budget = [{ rule: RATE_LIMITS.counterPinDevice, key: d.deviceId }];
  const locked = (retryAfterSeconds: number) => refuse({ reason: "pin_locked", ...lockUntil(deps.now(), retryAfterSeconds, d.timeZone ?? DEFAULT_TIME_ZONE) }, retryAfterSeconds);
  const verdict = await deps.limiter.hit(budget, { failClosed: true });
  if (!verdict.allowed) {
    if (verdict.unavailable) return fail("UNAVAILABLE");
    const first = await deps.limiter.hit([{ rule: RATE_LIMITS.counterPinLockDevice, key: d.deviceId }], { failClosed: true });
    if (first.allowed) await deps.events.record({ kind: "counter.pin_lockout", severity: "critical", statusCode: 429, partnerId: d.partnerId, ip: d.requestIp, ...eventWho(d) });
    return locked(verdict.retryAfterSeconds);
  }
  const parsed = pinInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const attendant = await deps.store.attendantByPin(d.partnerId, deps.pinDigest(d.partnerId, parsed.data.pin), d.deviceId);
  if (!attendant) {
    await deps.events.record({ kind: "counter.pin_failed", severity: "warning", statusCode: 403, partnerId: d.partnerId, ip: d.requestIp, ...eventWho(d) });
    // Every attempt already counted: when none is left, the next one is the lock, so say so now.
    const after = await deps.limiter.peek(budget, { failClosed: true });
    if (!after.allowed && !after.unavailable) return locked(after.retryAfterSeconds);
    return refuse({ reason: "wrong_pin", attemptsLeft: after.allowed ? await triesLeft(deps.limiter, budget) : null });
  }
  const now = deps.now();
  await deps.shifts.write({ origin: originOf(d), partnerId: d.partnerId, staffId: attendant.id, startedAt: now, lastAt: now });
  deps.metrics?.count([{ metric: "balcao.turnos", partnerId: d.partnerId }]);
  return ok({ attendant: attendant.name });
}

export async function endShift(deps: CounterDeps): Promise<Result<{ ended: true }>> {
  await deps.shifts.clear();
  return ok({ ended: true });
}

/** Every action runs inside a live shift and extends it. */
async function withShift<T>(deps: CounterDeps, actor: CounterActor, work: (d: CounterDevice, attendant: Attendant) => Promise<Result<T>>): Promise<Result<T>> {
  const d = device(actor);
  if (!d) return fail("FORBIDDEN", { message: DEVICE_ONLY });
  const live = await liveShift(deps, d);
  if (!live) {
    await deps.shifts.clear();
    return fail("UNAUTHENTICATED", { message: NO_SHIFT });
  }
  await deps.shifts.write({ ...live.shift, lastAt: deps.now() });
  return work(d, live.attendant);
}

async function writeBudget(deps: CounterDeps, d: CounterDevice, attendant: Attendant): Promise<Result<never> | null> {
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.counterWriteStaff, key: attendant.id }]);
  if (verdict.allowed) return null;
  await deps.events.record({ kind: "rate_limit.counter_write", severity: "warning", statusCode: 429, partnerId: d.partnerId, ip: d.requestIp, ...eventWho(d) });
  return fail("RATE_LIMITED", { message: `Muitos registros seguidos. Aguarde ${formatWait(verdict.retryAfterSeconds)}.`, retryAfterSeconds: verdict.retryAfterSeconds });
}

/**
 * US8.2 — one field, CPF or member code. The answer is the verdict of every card found in a school
 * partnered with this store, never a CPF. Every lookup is logged by the HMAC of what was typed; past
 * 5 misses in 15 minutes or 120 lookups in an hour the attendant is blocked and security is told.
 */
export async function lookupMember(deps: CounterDeps, actor: CounterActor, raw: { input: string }): Promise<Result<LookupView>> {
  return withShift(deps, actor, async (d, attendant) => {
    const target = parseCounterInput(raw.input);
    if (!target) return fail("VALIDATION_FAILED", { message: "Digite um CPF válido ou o código da carteirinha, como KNN-7F4K2.", fields: { input: ["Digite um CPF válido ou o código da carteirinha."] } });
    const digests = { input: deps.inputDigest(target), cpf: target.kind === "cpf" ? deps.cpfDigest(target.cpf) : null };
    const outcome = await deps.store.lookup(d, attendant, target, digests);
    if ("blocked" in outcome) {
      await deps.events.record({
        kind: "counter.scan_blocked", severity: "critical", statusCode: 429, partnerId: d.partnerId, ip: d.requestIp,
        ...eventWho(d), metadata: { ...eventWho(d).metadata, reason: outcome.blocked.reason, staff: attendant.id },
      });
      return fail("RATE_LIMITED", { message: `Muitas consultas sem resultado. Aguarde ${formatWait(outcome.blocked.retryAfterSeconds)} ou chame o responsável pela loja.`, retryAfterSeconds: outcome.blocked.retryAfterSeconds });
    }
    deps.metrics?.count(lookupHits(outcome.cards, d.partnerId));
    const unphotographed = photoNoticeTargets(outcome.cards);
    if (unphotographed.length > 0) deps.photoNotices?.send(unphotographed);
    return ok({
      cards: outcome.cards.map(({ photoId, schoolId: _schoolId, ...card }) => ({ ...card, photoUrl: photoId ? deps.photoLink(photoId, d.partnerId, attendant.id) : null })),
    });
  });
}

const confirmInput = z.object({
  memberId: z.uuid(),
  benefitId: z.uuid(),
  method: z.enum(["cpf", "member_code"]),
  photoChecked: z.enum(["on", ""]).default(""),
  purchase: z.string().max(20),
  courtesy: z.boolean(),
  // D183: only a courtesy may come without it, and the database refuses that too when the card has a photo.
}).refine((v) => v.photoChecked === "on" || v.courtesy, { path: ["photoChecked"], error: "Confirme que conferiu a foto." });

const CONFIRM_MESSAGE = {
  courtesy_used: "Esta pessoa já usou a cortesia. Não conceder o desconto.",
  photo_unchecked: "Esta carteirinha tem foto aprovada. Consulte de novo e confira o rosto com a foto.",
  purchase_too_high: "O valor da compra parece alto demais. Confira e digite de novo.",
  purchase_required: "Digite o valor da compra: a instituição pede o valor real.",
  benefit_not_found: "Esta oferta não está mais disponível. Consulte de novo.",
} as const;

/**
 * US8.3/US8.4 — the second step: the use is recorded. The database locks the offer, repeats the
 * verdict and counts; two attendants confirming at once cannot both take the last use. A verdict
 * that flipped since the lookup comes back as a denial, not an error.
 */
export async function confirmUse(deps: CounterDeps, actor: CounterActor, raw: Record<string, string>): Promise<Result<UseResult>> {
  return withShift(deps, actor, async (d, attendant) => {
    const parsed = confirmInput.safeParse({ ...raw, courtesy: raw.courtesy === "on" });
    if (!parsed.success) return failFromZod(parsed.error);
    const purchase = parsePurchase(parsed.data.purchase);
    if (purchase === "invalid") return fail("VALIDATION_FAILED", { message: "Digite o valor da compra, como 45,90.", fields: { purchase: ["Digite o valor da compra, como 45,90."] } });
    const blocked = await writeBudget(deps, d, attendant);
    if (blocked) return blocked;
    const outcome = await deps.store.confirm(d, attendant, {
      memberId: parsed.data.memberId, benefitId: parsed.data.benefitId, method: parsed.data.method as Method, photoChecked: parsed.data.photoChecked === "on", purchaseCents: purchase, courtesy: parsed.data.courtesy,
    });
    if ("rejected" in outcome) {
      if (outcome.rejected === "no_shift") {
        // The attendant was suspended (or the store paused) since the shift began: back to the PIN pad.
        await deps.shifts.clear();
        return fail("UNAUTHENTICATED", { message: NO_SHIFT });
      }
      const field = outcome.rejected === "purchase_too_high" || outcome.rejected === "purchase_required" ? { purchase: [CONFIRM_MESSAGE[outcome.rejected]] } : undefined;
      return fail(outcome.rejected === "benefit_not_found" ? "NOT_FOUND" : "PRECONDITION_FAILED", { message: CONFIRM_MESSAGE[outcome.rejected], ...(field ? { fields: field } : {}) });
    }
    if (!outcome.approved) {
      deps.metrics?.count([confirmHit(parsed.data.memberId, parsed.data.benefitId, d.partnerId, outcome.reason)]);
      return ok<UseResult>(outcome);
    }
    const { offerType, ...use } = outcome;
    if (!use.duplicate && offerType) {
      deps.analytics?.track("redemption_confirmed", { offer_type: offerType, value_mode: use.saving.mode });
      if (use.courtesy) deps.analytics?.track("courtesy_granted", {});
    }
    return ok<UseResult>(use);
  });
}

const cancelInput = z.object({ redemptionId: z.uuid(), reason: z.string().trim().min(3, "Explique o motivo (mínimo 3 caracteres).").max(280, "Use até 280 caracteres.") });

/** US8.5 — only the attendant who registered it, within 24 hours (D13, D67); the quota and the courtesy come back. */
export async function cancelUse(deps: CounterDeps, actor: CounterActor, raw: { redemptionId: string; reason: string }): Promise<Result<{ cancelled: true }>> {
  return withShift(deps, actor, async (d, attendant) => {
    const parsed = cancelInput.safeParse(raw);
    if (!parsed.success) return failFromZod(parsed.error);
    const blocked = await writeBudget(deps, d, attendant);
    if (blocked) return blocked;
    const outcome: CancelOutcome = await deps.store.cancel(d, attendant, parsed.data.redemptionId, parsed.data.reason);
    if (outcome === "not_found") return fail("NOT_FOUND", { message: "Só quem registrou o uso pode cancelá-lo." });
    if (outcome === "too_late") return fail("PRECONDITION_FAILED", { message: "O cancelamento só vale até 24 horas depois do registro." });
    deps.analytics?.track("redemption_cancelled", {});
    return ok({ cancelled: true });
  });
}

/** US8.5 — the attendant's own registrations of the last 24 hours. */
export async function recentUses(deps: CounterDeps, actor: CounterActor): Promise<Result<RecentUse[]>> {
  const d = device(actor);
  if (!d) return fail("FORBIDDEN", { message: DEVICE_ONLY });
  const live = await liveShift(deps, d);
  if (!live) return fail("UNAUTHENTICATED", { message: NO_SHIFT });
  return ok(await deps.store.recent(d, live.attendant));
}

/** D166 — the store's benefits per institution and what changed, for the attendant of the live shift. */
export async function offerBoard(deps: CounterDeps, actor: CounterActor): Promise<Result<OfferBoard>> {
  const d = device(actor);
  if (!d) return fail("FORBIDDEN", { message: DEVICE_ONLY });
  const live = await liveShift(deps, d);
  if (!live) return fail("UNAUTHENTICATED", { message: NO_SHIFT });
  return ok(buildOfferBoard(await deps.store.offerBoard(d, live.attendant), new Date(deps.now())));
}

/** D166 — clears the attendant's own mark in the menu. */
export async function markOffersSeen(deps: CounterDeps, actor: CounterActor): Promise<Result<null>> {
  const d = device(actor);
  if (!d) return fail("FORBIDDEN", { message: DEVICE_ONLY });
  const live = await liveShift(deps, d);
  if (!live) return fail("UNAUTHENTICATED", { message: NO_SHIFT });
  await deps.store.markOffersSeen(d, live.attendant);
  return ok(null);
}
