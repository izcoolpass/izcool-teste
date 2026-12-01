import { formatWait, RATE_LIMITS } from "@/modules/security";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { platformAudience, platformNoticeInput, pushSettingsInput, schoolPushCapInput } from "../domain/platform";
import type { AudienceReach, PlatformNoticeDeps } from "./platform-ports";
import type { Viewer } from "./ports";

/** The form fields as the actions read them: text for single fields, lists for `ids` and `roles` (repeated inputs). */
export interface PlatformNoticeRaw {
  kind?: string; title?: string; body?: string; link?: string; scope?: string; ids?: string[]; roles?: string[];
}

const limited = (seconds: number) => fail("RATE_LIMITED", { message: `Muitas operações seguidas. Aguarde ${formatWait(seconds)} e tente de novo.`, retryAfterSeconds: seconds });
const audienceOf = (raw: PlatformNoticeRaw) => ({ scope: raw.scope, ids: raw.ids ?? [], roles: raw.roles ?? [] });

/** How many accounts and devices a notice to this audience reaches right now (the SQL function checks the super admin). */
export async function previewPlatformNotice(deps: PlatformNoticeDeps, viewer: Viewer, raw: PlatformNoticeRaw): Promise<Result<AudienceReach>> {
  const parsed = platformAudience.safeParse(audienceOf(raw));
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.platformNoticePreviewAdmin, key: viewer.accountId }]);
  if (!verdict.allowed) return limited(verdict.retryAfterSeconds);
  return ok(await deps.store.audience(viewer, parsed.data));
}

/** ONE transaction in the database (guard, cap and pause rules, one insert-select, the send record and the audit row without the text). */
export async function sendPlatformNotice(deps: PlatformNoticeDeps, viewer: Viewer, raw: PlatformNoticeRaw): Promise<Result<{ recipients: number; pushQueued: number }>> {
  const parsed = platformNoticeInput.safeParse({ kind: raw.kind, title: raw.title, body: raw.body, link: raw.link, audience: audienceOf(raw) });
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.platformNoticeAdmin, key: viewer.accountId }], { failClosed: true });
  if (!verdict.allowed) return limited(verdict.retryAfterSeconds);
  const outcome = await deps.store.send(viewer, parsed.data);
  if (outcome.status === "empty") return fail("PRECONDITION_FAILED", { message: "Ninguém com acesso ao app faz parte deste público agora." });
  return ok({ recipients: outcome.recipients, pushQueued: outcome.pushQueued });
}

const digit = (v: string | undefined) => (v !== undefined && /^\d$/.test(v.trim()) ? Number(v) : Number.NaN);
const checked = (v: string | undefined) => v === "on" || v === "true";

/** Pause switches and the platform's maximum weekly cap. `pausedSources` is the list of checked types. */
export async function savePlatformPushSettings(
  deps: PlatformNoticeDeps, viewer: Viewer, raw: { pausedAll?: string; pausedSources?: string[]; maxWeeklyCap?: string },
): Promise<Result<{ saved: true }>> {
  const parsed = pushSettingsInput.safeParse({ pausedAll: checked(raw.pausedAll), pausedSources: raw.pausedSources ?? [], maxWeeklyCap: digit(raw.maxWeeklyCap) });
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.platformPushSettingsAdmin, key: viewer.accountId }]);
  if (!verdict.allowed) return limited(verdict.retryAfterSeconds);
  await deps.store.setPushSettings(viewer, parsed.data);
  return ok({ saved: true });
}

/** One school's weekly push cap and its lock ("a escola não edita"). */
export async function saveSchoolPushCap(deps: PlatformNoticeDeps, viewer: Viewer, raw: { schoolId?: string; cap?: string; locked?: string }): Promise<Result<{ saved: true }>> {
  const parsed = schoolPushCapInput.safeParse({ schoolId: raw.schoolId, cap: digit(raw.cap), locked: checked(raw.locked) });
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.platformPushSettingsAdmin, key: viewer.accountId }]);
  if (!verdict.allowed) return limited(verdict.retryAfterSeconds);
  await deps.store.setSchoolPushCap(viewer, parsed.data);
  return ok({ saved: true });
}
