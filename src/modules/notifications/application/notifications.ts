import { formatWait, RATE_LIMITS } from "@/modules/security";
import { clientTerms } from "@/shared/domain/client-terms";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { markReadInput, noticeInput, NOTICE_WEEKLY_CAP } from "../domain/notification";
import type { NoticeActor, NotificationDeps, Viewer } from "./ports";

const limited = (seconds: number) => fail("RATE_LIMITED", { message: `Muitas operações seguidas. Aguarde ${formatWait(seconds)} e tente de novo.`, retryAfterSeconds: seconds });
const coordinationOnly = (actor: NoticeActor) => {
  const t = clientTerms(actor.clientKind);
  return `Só ${t.theAdmin} envia avisos. ${t.Staff} acompanha a lista.`;
};

/** Mark one notice of the caller's account (input `id`) or all of them. RLS and the SQL function only ever touch the caller's own rows. */
export async function markNotificationsRead(deps: NotificationDeps, viewer: Viewer, raw: Record<string, string>): Promise<Result<{ marked: number }>> {
  const parsed = markReadInput.safeParse({ id: raw.id || undefined });
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.notificationReadAccount, key: viewer.accountId }]);
  if (!verdict.allowed) return limited(verdict.retryAfterSeconds);
  return ok({ marked: await deps.store.markRead(viewer, parsed.data.id ?? null) });
}

/** How many accounts a notice to this audience reaches right now, shown before the coordination confirms. The whole notice is checked first, so the dialog never opens for a send that would fail. */
export async function previewSchoolNoticeAudience(deps: NotificationDeps, actor: NoticeActor, raw: Record<string, string>): Promise<Result<{ recipients: number }>> {
  if (!actor.schoolId || !actor.canWrite) return fail("FORBIDDEN", { message: coordinationOnly(actor) });
  const parsed = noticeInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([{ rule: RATE_LIMITS.schoolNoticePreviewAccount, key: actor.accountId }]);
  if (!verdict.allowed) return limited(verdict.retryAfterSeconds);
  return ok({ recipients: await deps.store.audienceCount(actor, actor.schoolId, parsed.data.audience) });
}

/** One transaction in the database: guard, weekly cap, ONE insert-select to the audience, the sent record and the audit row (count and audience, never the text). */
export async function sendSchoolNotice(deps: NotificationDeps, actor: NoticeActor, raw: Record<string, string>): Promise<Result<{ recipients: number; pushQueued: number }>> {
  if (!actor.schoolId || !actor.canWrite) return fail("FORBIDDEN", { message: coordinationOnly(actor) });
  const parsed = noticeInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const verdict = await deps.limiter.hit([
    { rule: RATE_LIMITS.schoolNoticeAccount, key: actor.accountId },
    { rule: RATE_LIMITS.schoolNoticeSchool, key: actor.schoolId },
  ], { failClosed: true });
  if (!verdict.allowed) return limited(verdict.retryAfterSeconds);
  const outcome = await deps.store.send(actor, actor.schoolId, parsed.data);
  if (outcome.status === "cap") return fail("PRECONDITION_FAILED", { message: `Já foram enviados ${NOTICE_WEEKLY_CAP} avisos nos últimos 7 dias. Aguarde para enviar outro.` });
  if (outcome.status === "push_cap") return fail("PRECONDITION_FAILED", { message: "Já foi enviado um aviso com push nos últimos 7 dias. Envie este só na caixa ou aguarde." });
  if (outcome.status === "empty") return fail("PRECONDITION_FAILED", { message: "Ninguém com acesso ao app faz parte deste público agora." });
  return ok({ recipients: outcome.recipients, pushQueued: outcome.pushQueued });
}
