import { formatWait, RATE_LIMITS } from "@/modules/security";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { pushPayload, pushRemoveInput, pushSignalInput, pushSubscriptionInput, tallyBySend, type DeliveryOutcome } from "../domain/push";
import type { Viewer } from "./ports";
import type { DeliveryReport, DeviceSubscription, PushDeliveryDeps, PushSignalDeps, PushSubscriptionDeps } from "./push-ports";

const limited = (seconds: number) => fail("RATE_LIMITED", { message: `Muitas alterações seguidas. Aguarde ${formatWait(seconds)} e tente de novo.`, retryAfterSeconds: seconds });

/** Turn the phone alerts on for the caller's own device. The row always belongs to the caller (the SQL function reads the session, not the input). */
export async function savePushSubscription(deps: PushSubscriptionDeps, viewer: Viewer, raw: Record<string, string>): Promise<Result<{ saved: true }>> {
  const parsed = pushSubscriptionInput.safeParse({ endpoint: raw.endpoint, p256dh: raw.p256dh, auth: raw.auth, userAgent: raw.userAgent || undefined });
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.pushSubscriptionAccount, key: viewer.accountId }]);
  if (!verdict.allowed) return limited(verdict.retryAfterSeconds);
  await deps.store.save(viewer, parsed.data);
  return ok({ saved: true });
}

/** Turn the alerts off for one device. Someone else's endpoint is simply "not found": the SQL function only deletes the caller's rows. */
export async function removePushSubscription(deps: PushSubscriptionDeps, viewer: Viewer, raw: Record<string, string>): Promise<Result<{ removed: boolean }>> {
  const parsed = pushRemoveInput.safeParse({ endpoint: raw.endpoint });
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.pushSubscriptionAccount, key: viewer.accountId }]);
  if (!verdict.allowed) return limited(verdict.retryAfterSeconds);
  return ok({ removed: await deps.store.remove(viewer, parsed.data.endpoint) });
}

export type PushRun =
  | { skipped: "push_not_configured" }
  | { skipped?: undefined; claimed: number; delivered: number; failed: number; removed: number };

const SEND_BATCH = 10;

async function sendSafely(deps: PushDeliveryDeps, device: DeviceSubscription, payload: string): Promise<DeliveryOutcome> {
  try {
    return await deps.sender!.send(device, payload);
  } catch {
    return "failed";
  }
}

/**
 * Pushes what the database queued (`is_push`, `sent_at null`, created in the last 24 h) to every device of the account.
 * The claim stamps `sent_at` first, so two runs never send the same notice twice (at most once: a push that fails is not retried, the inbox still has it).
 * Without VAPID keys nothing is claimed and the inbox keeps working.
 */
export async function deliverPendingPush(deps: PushDeliveryDeps, limit: number): Promise<PushRun> {
  if (!deps.sender) return { skipped: "push_not_configured" };
  const due = await deps.store.claimDue(Math.max(1, Math.min(Math.trunc(limit), 500)));
  const report: DeliveryReport = { succeeded: [], failed: [], gone: [] };
  const jobs = due.flatMap((n) => {
    const payload = pushPayload({ ...n, signal: n.sendId ? { sid: n.sendId, sig: deps.sign(n.sendId) } : null });
    return n.devices.map((device) => ({ device, payload, sendId: n.sendId }));
  });
  const results: { sendId: string | null; outcome: DeliveryOutcome }[] = [];
  for (let i = 0; i < jobs.length; i += SEND_BATCH) {
    const batch = jobs.slice(i, i + SEND_BATCH);
    const outcomes = await Promise.all(batch.map((job) => sendSafely(deps, job.device, job.payload)));
    outcomes.forEach((outcome, index) => {
      results.push({ sendId: batch[index]!.sendId, outcome });
      const id = batch[index]!.device.id;
      (outcome === "sent" ? report.succeeded : outcome === "gone" ? report.gone : report.failed).push(id);
    });
  }
  // A device can appear once per due notice; each list keeps unique ids so one bad run counts one failure per device.
  const unique = (ids: string[]) => [...new Set(ids)];
  const final: DeliveryReport = { succeeded: unique(report.succeeded), failed: unique(report.failed), gone: unique(report.gone) };
  final.failed = final.failed.filter((id) => !final.succeeded.includes(id) && !final.gone.includes(id));
  if (jobs.length > 0) await deps.store.record(final, tallyBySend(results));
  return { claimed: due.length, delivered: final.succeeded.length, failed: final.failed.length, removed: final.gone.length };
}

/** Daily: the birthday and win-back offers (one SQL function, same eligibility, prefs and weekly cap as the publish push). */
export async function queueAutomaticOfferPushes(deps: PushDeliveryDeps): Promise<{ skipped: "push_not_configured" } | { skipped?: undefined; queued: number }> {
  if (!deps.sender) return { skipped: "push_not_configured" };
  return { queued: await deps.store.queueAutomatic() };
}

/**
 * D155 — the service worker reports "displayed" or "clicked" for a send. Public and anonymous: no account, no cookie.
 * The signature proves the id came from a push we sent; the answer never says whether an id exists.
 * A device can count more than once inside the rate limit, so the numbers are approximate.
 */
export async function recordPushSignal(deps: PushSignalDeps, raw: unknown, ip: string | null): Promise<Result<{ recorded: true }>> {
  const parsed = pushSignalInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.pushSignalIp, key: ip ?? "unknown" }]);
  if (!verdict.allowed) return limited(verdict.retryAfterSeconds);
  if (deps.verify(parsed.data.sid, parsed.data.sig)) await deps.store.record(parsed.data.sid, parsed.data.signal);
  return ok({ recorded: true });
}
