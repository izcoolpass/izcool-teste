import { formatWait, RATE_LIMITS, type RateRule } from "@/modules/security";
import { clientTerms } from "@/shared/domain/client-terms";
import { formatDate } from "@/shared/ui/format";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { decideSlotReleaseInput, platformSlotRulesInput, requestSlotReleaseInput, schoolSlotRulesInput, slotWaitText, type SlotRules } from "../domain/slot-request";
import type { HolderActor, ScopedDecider, SlotDecider, SlotRequestDeps } from "./ports";

/**
 * D160/D180 — after a removal the slot stays locked (D10). The holder may ask the institution to free it, with a
 * written reason, when the institution allows it, after its wait and inside its limit. The institution's admin
 * or the super admin decides; either answer reaches the holder's inbox.
 */

const OWN_FAMILY = "Você não decide pedidos que envolvem a sua própria família. Peça a outra pessoa da equipe.";

async function throttle(deps: SlotRequestDeps, actor: { accountId: string; requestIp: string | null; schoolId: string | null }, rules: RateRule[], event: string): Promise<Result<never> | null> {
  const verdict = await deps.limiter.hit(rules.map((rule, i) => ({ rule, key: i === 0 ? actor.accountId : (actor.schoolId ?? actor.accountId) })));
  if (verdict.allowed) return null;
  await deps.events.record({ kind: `rate_limit.${event}`, severity: "warning", statusCode: 429, actorAccountId: actor.accountId, schoolId: actor.schoolId, ip: actor.requestIp });
  return fail("RATE_LIMITED", { message: `Muitas tentativas seguidas. Aguarde ${formatWait(verdict.retryAfterSeconds)} e tente de novo.`, retryAfterSeconds: verdict.retryAfterSeconds });
}

const WRITE = [RATE_LIMITS.dependentWriteAccount, RATE_LIMITS.dependentWriteSchool];

/** The holder asks to free one of their locked slots (`slotIndex`, 1 to 4). The card and the school come from the session. */
export async function requestSlotRelease(deps: SlotRequestDeps, actor: HolderActor, raw: Record<string, string>): Promise<Result<{ requestId: string }>> {
  if (!actor.memberId || !actor.schoolId) return fail("FORBIDDEN", { message: "Só o titular da carteirinha pede para liberar uma vaga." });
  const holder = { ...actor, memberId: actor.memberId, schoolId: actor.schoolId };
  const parsed = requestSlotReleaseInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const limited = await throttle(deps, holder, WRITE, "dependent_write");
  if (limited) return limited;

  const t = clientTerms(actor.clientKind);
  const outcome = await deps.store.request(holder, parsed.data.slotIndex, parsed.data.reason);
  switch (outcome.kind) {
    case "created":
      return ok({ requestId: outcome.requestId });
    case "switch_off":
      return fail("PRECONDITION_FAILED", { message: `Esta ${t.org} não recebe pedidos para liberar vagas.` });
    case "not_locked":
      return fail("PRECONDITION_FAILED", { message: "Esta vaga não está travada por uma remoção." });
    case "request_pending":
      return fail("CONFLICT", { message: slotWaitText(outcome, formatDate) ?? "" });
    case "limit_reached":
    case "too_soon":
      return fail("PRECONDITION_FAILED", { message: slotWaitText(outcome, formatDate) ?? "" });
    case "holder_inactive":
    case "not_found":
      return fail("NOT_FOUND", { message: "Esta vaga não foi encontrada." });
  }
}

/** The institution's school comes from the profile; the super admin names the school in the form. */
function scoped(actor: SlotDecider, schoolId: string | undefined): ScopedDecider | null {
  if (actor.by === "institution" && actor.schoolId) return { ...actor, by: "institution", schoolId: actor.schoolId };
  if (actor.by === "platform" && schoolId) return { ...actor, by: "platform", schoolId };
  return null;
}

const DECIDER_ONLY = (actor: SlotDecider) => `Só ${clientTerms(actor.clientKind).theAdmin} decide os pedidos para liberar vagas.`;

/** Approve: the slot is free at once. Reject: the lock stays and the holder reads the reason (10 to 300 characters). D99 applies. */
export async function decideSlotRelease(deps: SlotRequestDeps, actor: SlotDecider, raw: Record<string, string>): Promise<Result<{ decision: "approve" | "reject" }>> {
  if (!actor.by) return fail("FORBIDDEN", { message: DECIDER_ONLY(actor) });
  const parsed = decideSlotReleaseInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const decider = scoped(actor, parsed.data.schoolId);
  if (!decider) return fail("FORBIDDEN", { message: DECIDER_ONLY(actor) });
  const limited = await throttle(deps, decider, WRITE, "dependent_write");
  if (limited) return limited;

  const { requestId, decision, reason } = parsed.data;
  const outcome = await deps.store.decide(decider, requestId, decision, decision === "reject" ? reason : null);
  switch (outcome) {
    case "ok":
      return ok({ decision });
    case "own_household":
      return fail("FORBIDDEN", { message: OWN_FAMILY });
    case "already_decided":
      return fail("CONFLICT", { message: "Este pedido não está mais aguardando." });
    case "limit_reached":
      return fail("PRECONDITION_FAILED", { message: "Este titular já teve uma vaga liberada dentro do limite. Recuse o pedido ou mude o limite em Pedidos de vaga." });
    case "not_found":
      return fail("NOT_FOUND", { message: "Este pedido não foi encontrado." });
  }
}

/**
 * The rules of the request form: the switch (starts off), the wait after a removal or refusal and the limit of
 * approved releases. The institution's admin saves them for their own school; the super admin for any, with a
 * reason, audited as a support edit (D144 pattern).
 */
export async function saveSlotRules(deps: SlotRequestDeps, actor: SlotDecider, raw: Record<string, string>): Promise<Result<SlotRules>> {
  if (!actor.by) return fail("FORBIDDEN", { message: `Só ${clientTerms(actor.clientKind).theAdmin} muda estas regras.` });
  const parsed = actor.by === "platform" ? platformSlotRulesInput.safeParse(raw) : schoolSlotRulesInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { schoolId, reason, ...rules } = parsed.data as SlotRules & { schoolId?: string; reason?: string };
  const decider = scoped(actor, schoolId);
  if (!decider) return fail("FORBIDDEN");
  const limited = await throttle(deps, decider, [RATE_LIMITS.supportActionAdmin], "support_action");
  if (limited) return limited;

  const outcome = await deps.store.setRules(decider, rules, reason ?? null);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome === "unchanged") return fail("PRECONDITION_FAILED", { message: "Nada mudou." });
  return ok(rules);
}
