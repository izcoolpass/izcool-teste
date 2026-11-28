import { formatWait, RATE_LIMITS, type RateCheck } from "@/modules/security";
import { deviceLabel, isLinkCode, normaliseAccessCode } from "@/shared/domain/counter-access";
import { fail, ok, type Result } from "@/shared/kernel/result";
import type { CounterActor, DeviceActor, LinkContext, LinkDeps, LinkRequest } from "./ports";

/**
 * D139 — the store's counter link. Everything here is public: no account, no Supabase session. The only
 * proofs are the code in the URL (not a secret), the device cookie and the attendant's personal code.
 */

/** The link of the URL and the device of the cookie. `actor` is null while the browser is unknown (or its device was switched off). */
export interface LinkState {
  link: LinkContext;
  actor: DeviceActor | null;
  /** The device has at least one attendant released on it: the PIN pad makes sense. */
  enrolled: boolean;
}

/** null = the page answers "not found", the same for an unknown code, a rotated link and a paused store. */
export async function openLink(deps: LinkDeps, code: string, request: LinkRequest): Promise<LinkState | null> {
  if (!isLinkCode(code)) return null;
  const link = await deps.links.linkByCode(code);
  if (!link) return null;
  const token = await deps.deviceCookie.read();
  const known = token ? await deps.links.deviceByTokenDigest(link.linkId, deps.deviceTokenDigest(token)) : null;
  if (!known) return { link, actor: null, enrolled: false };
  return { link, actor: { deviceId: known.id, linkId: link.linkId, requestIp: request.requestIp, partnerId: link.partnerId }, enrolled: known.enrolled };
}

/** The counter actor for the shift cookie, photo links and actions: null while the device is unknown. */
export const linkActor = (state: LinkState | null): CounterActor | null => state?.actor ?? null;

const CODE_MESSAGE = "Código incorreto.";

/**
 * "Digite o seu código de atendente". `state` is what `openLink` already resolved for this request (null = not found).
 * A right code releases THIS device for that attendant (creating the device when the browser has none) and opens the
 * shift; the lookup of the code and the enrolment are ONE transaction. Only WRONG codes count, per client IP (5),
 * per device (when its cookie is valid) and per link (30, the ceiling): the limiter is read first, so a guesser stops
 * at the limit and a typo with the wrong format costs nothing. A wrong code says nothing about which codes exist.
 */
export async function enrollWithCode(deps: LinkDeps, code: string, state: LinkState | null, raw: { code: string }, request: LinkRequest): Promise<Result<{ attendant: string }>> {
  if (!state) return fail("NOT_FOUND");
  const { link } = state;
  const budget: RateCheck[] = [
    { rule: RATE_LIMITS.counterCodeLink, key: link.linkId },
    ...(request.requestIp ? [{ rule: RATE_LIMITS.counterCodeIp, key: request.requestIp }] : []),
    ...(state.actor ? [{ rule: RATE_LIMITS.counterCodeDevice, key: state.actor.deviceId }] : []),
  ];
  const open = await deps.limiter.peek(budget, { failClosed: true });
  if (!open.allowed) return fail("RATE_LIMITED", { message: `Muitas tentativas de código. Aguarde ${formatWait(open.retryAfterSeconds)}.`, retryAfterSeconds: open.retryAfterSeconds });

  const normalised = normaliseAccessCode(raw.code);
  if (!normalised) return fail("VALIDATION_FAILED", { message: "O código tem 8 letras e números, como K7M2-9QXA.", fields: { code: ["O código tem 8 letras e números, como K7M2-9QXA."] } });

  // No account behind a released device: the event carries the store, the link and (when known) the device.
  const about = { actorAccountId: null, partnerId: link.partnerId, ip: request.requestIp, metadata: { link: link.linkId, ...(state.actor ? { device: state.actor.deviceId } : {}) } };
  const token = deps.newDeviceToken();
  const enrolled = await deps.links.enroll({
    link, digest: deps.accessCodeDigest(link.partnerId, normalised), deviceId: state.actor?.deviceId ?? null, newTokenDigest: deps.deviceTokenDigest(token), label: deviceLabel(request.userAgent), requestIp: request.requestIp,
  });
  // The link or the store went away between the lookup and the write: same answer as an unknown link.
  if (enrolled === "gone") return fail("NOT_FOUND");
  if (enrolled === "wrong_code") {
    await deps.limiter.hit(budget, { failClosed: true });
    await deps.events.record({ kind: "counter.code_failed", severity: "warning", statusCode: 403, ...about });
    // The failure that fills the budget starts the lockout: security hears about it once.
    if (!(await deps.limiter.peek(budget, { failClosed: true })).allowed) {
      await deps.events.record({ kind: "counter.code_lockout", severity: "critical", statusCode: 429, ...about });
    }
    return fail("FORBIDDEN", { message: CODE_MESSAGE, fields: { code: [CODE_MESSAGE] } });
  }
  // A new device gets its token; a second attendant on a known device renews the same cookie (30 more days).
  if (enrolled.created) await deps.deviceCookie.write(code, token);
  else await renewDeviceCookie(deps, code);
  const now = deps.now();
  await deps.shifts.write({ origin: { kind: "device", id: enrolled.deviceId }, partnerId: link.partnerId, staffId: enrolled.attendant.id, startedAt: now, lastAt: now });
  return ok({ attendant: enrolled.attendant.name });
}

/** Each new shift pushes the cookie's 30 days forward, in step with the database's "last use". */
export async function renewDeviceCookie(deps: LinkDeps, code: string): Promise<void> {
  const token = await deps.deviceCookie.read();
  if (token) await deps.deviceCookie.write(code, token);
}
