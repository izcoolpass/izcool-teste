import { RATE_LIMITS, type RateCheck } from "@/modules/security";
import { deviceLabel, isLinkCode, normaliseAccessCode } from "@/shared/domain/counter-access";
import { fail, ok, type Result } from "@/shared/kernel/result";
import { lockUntil, refuse, type LinkRefusal } from "../domain/link-refusal";
import type { DeviceActor, DeviceRowStatus, LinkContext, LinkDeps, LinkRequest } from "./ports";
import { triesLeft } from "./tries-left";

/**
 * D139/D159 — the store's counter link. Everything here is public: no account, no Supabase session. The only
 * proofs are the code in the URL (not a secret), the device cookie, the STORE's activation code (D159: one per
 * store, held by the store owner) and, for each shift, the attendant's PIN.
 */

/** What the browser of the request is: no cookie / unknown token, or the state of its device row. */
export type LinkDeviceStatus = "none" | DeviceRowStatus;

/** The link of the URL and the device of the cookie. `actor` is set only for a device released for the store. */
export interface LinkState {
  link: LinkContext;
  actor: DeviceActor | null;
  /** The device is released for the store: the PIN pad makes sense. Same as `actor !== null`. */
  enrolled: boolean;
  device: LinkDeviceStatus;
}

/** `state` is null when the link does not open; `closed` then says why (unknown/rotated, or the store is paused). */
export interface LinkOpening {
  state: LinkState | null;
  closed: Extract<LinkRefusal, { reason: "link_unknown" | "store_paused" }> | null;
}

const UNKNOWN: LinkOpening = { state: null, closed: { reason: "link_unknown" } };

export async function openLink(deps: LinkDeps, code: string, request: LinkRequest): Promise<LinkOpening> {
  if (!isLinkCode(code)) return UNKNOWN;
  const found = await deps.links.linkByCode(code);
  if (!found) return UNKNOWN;
  if (!found.active) return { state: null, closed: { reason: "store_paused", storeName: found.storeName } };
  const { link } = found;
  const token = await deps.deviceCookie.read();
  const known = token ? await deps.links.deviceByTokenDigest(link.linkId, deps.deviceTokenDigest(token)) : null;
  if (!known || known.status !== "enrolled") return { state: { link, actor: null, enrolled: false, device: known?.status ?? "none" }, closed: null };
  const actor: DeviceActor = { deviceId: known.id, linkId: link.linkId, requestIp: request.requestIp, partnerId: link.partnerId, timeZone: link.timeZone };
  return { state: { link, actor, enrolled: true, device: "enrolled" }, closed: null };
}

/** Why a device that is not released for the store cannot act (the screens explain each one). */
export function deviceRefusal(device: LinkDeviceStatus): LinkRefusal {
  if (device === "revoked") return { reason: "device_revoked" };
  if (device === "expired") return { reason: "device_expired" };
  return { reason: "device_not_enrolled" };
}

/** The refusal of a link that did not open (null `state`). */
export const closedRefusal = (opening: LinkOpening): Result<never> => refuse(opening.closed ?? { reason: "link_unknown" });

/**
 * D159 — "Digite o código da loja". `opening` is what `openLink` already resolved for this request. A right code
 * releases THIS device for the store (creating the device when the browser has none or its device stopped being
 * valid); the match of the code and the enrolment are ONE transaction. No shift is opened: each attendant opens
 * their own with their PIN. Only WRONG codes count, per client IP (5), per device (when its cookie is valid) and per
 * link (30, the ceiling): the limiter is read first, so a guesser stops at the limit and a typo with the wrong format
 * costs nothing. A wrong code says how many tries are left (from 5 down), and nothing about the code itself.
 */
export async function enrollWithCode(deps: LinkDeps, code: string, opening: LinkOpening, raw: { code: string }, request: LinkRequest): Promise<Result<{ enrolled: true }>> {
  const { state } = opening;
  if (!state) return closedRefusal(opening);
  const { link } = state;
  const budget: RateCheck[] = [
    { rule: RATE_LIMITS.counterCodeLink, key: link.linkId },
    ...(request.requestIp ? [{ rule: RATE_LIMITS.counterCodeIp, key: request.requestIp }] : []),
    ...(state.actor ? [{ rule: RATE_LIMITS.counterCodeDevice, key: state.actor.deviceId }] : []),
  ];
  const locked = (retryAfterSeconds: number) => refuse({ reason: "store_code_locked", ...lockUntil(deps.now(), retryAfterSeconds, link.timeZone) }, retryAfterSeconds);
  const open = await deps.limiter.peek(budget, { failClosed: true });
  if (!open.allowed) return open.unavailable ? fail("UNAVAILABLE") : locked(open.retryAfterSeconds);

  const normalised = normaliseAccessCode(raw.code);
  if (!normalised) return fail("VALIDATION_FAILED", { message: "O código tem 8 letras e números, como K7M2-9QXA.", fields: { code: ["O código tem 8 letras e números, como K7M2-9QXA."] } });

  // No account behind a released device: the event carries the store, the link and (when known) the device.
  const about = { actorAccountId: null, partnerId: link.partnerId, ip: request.requestIp, metadata: { link: link.linkId, ...(state.actor ? { device: state.actor.deviceId } : {}) } };
  const token = deps.newDeviceToken();
  const enrolled = await deps.links.enroll({
    link, digest: deps.accessCodeDigest(link.partnerId, normalised), deviceId: state.actor?.deviceId ?? null, newTokenDigest: deps.deviceTokenDigest(token), label: deviceLabel(request.userAgent), requestIp: request.requestIp,
  });
  // The link or the store went away between the lookup and the write: the same answer as a link that does not open.
  if (enrolled === "gone") return refuse({ reason: "link_unknown" });
  if (enrolled === "wrong_code") {
    await deps.limiter.hit(budget, { failClosed: true });
    await deps.events.record({ kind: "counter.code_failed", severity: "warning", statusCode: 403, ...about });
    const after = await deps.limiter.peek(budget, { failClosed: true });
    if (!after.allowed && !after.unavailable) {
      // The failure that fills the budget starts the lockout: security hears about it once.
      await deps.events.record({ kind: "counter.code_lockout", severity: "critical", statusCode: 429, ...about });
      return locked(after.retryAfterSeconds);
    }
    return refuse({ reason: "wrong_store_code", attemptsLeft: after.allowed ? await triesLeft(deps.limiter, budget) : null });
  }
  // A new device gets its token; a known device renews the same cookie (30 more days).
  if (enrolled.created) await deps.deviceCookie.write(code, token);
  else await renewDeviceCookie(deps, code);
  return ok({ enrolled: true });
}

/** Each new shift pushes the cookie's 30 days forward, in step with the database's "last use". */
export async function renewDeviceCookie(deps: LinkDeps, code: string): Promise<void> {
  const token = await deps.deviceCookie.read();
  if (token) await deps.deviceCookie.write(code, token);
}
