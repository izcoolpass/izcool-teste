import { formatWait, RATE_LIMITS, type RateCheck } from "@/modules/security";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { benefitInput, benefitStatusInput, reviewBenefitInput } from "../domain/benefit";
import { EVENT_MAX_DAYS, FLASH_MAX_DAYS, type ReviewStatus } from "../domain/types";
import type { Moderator, ModeratorActor, OfferOwner, OfferOwnerActor, OffersDeps, Refused } from "./ports";

const OWNER_ONLY = "Só o responsável pela loja cria e edita ofertas.";
const MODERATOR_ONLY = "Só a coordenação da escola aprova ou recusa ofertas.";

async function overBudget(
  deps: Pick<OffersDeps, "limiter" | "events">,
  kind: string,
  checks: readonly RateCheck[],
  who: { accountId: string; requestIp: string | null; schoolId?: string; partnerId?: string },
): Promise<Result<never> | null> {
  const verdict = await deps.limiter.hit(checks);
  if (verdict.allowed) return null;
  await deps.events.record({
    kind: `rate_limit.${kind}`, severity: "warning", statusCode: 429, actorAccountId: who.accountId, ip: who.requestIp,
    ...(who.schoolId ? { schoolId: who.schoolId } : {}), ...(who.partnerId ? { partnerId: who.partnerId } : {}),
  });
  return fail("RATE_LIMITED", {
    message: `Muitas alterações seguidas. Aguarde ${formatWait(verdict.retryAfterSeconds)} e tente de novo.`,
    retryAfterSeconds: verdict.retryAfterSeconds,
  });
}

async function ownerOf(deps: OffersDeps, actor: OfferOwnerActor): Promise<Result<OfferOwner>> {
  if (!actor.partnerId) return fail("FORBIDDEN", { message: OWNER_ONLY });
  const partnerId = actor.partnerId;
  const blocked = await overBudget(
    deps, "offer_write",
    [{ rule: RATE_LIMITS.offerWriteAccount, key: actor.accountId }, { rule: RATE_LIMITS.offerWritePartner, key: partnerId }],
    { ...actor, partnerId },
  );
  return blocked ?? ok({ ...actor, partnerId });
}

async function moderatorOf(deps: OffersDeps, actor: ModeratorActor): Promise<Result<Moderator>> {
  if (!actor.schoolId || !actor.isCoordinator) return fail("FORBIDDEN", { message: MODERATOR_ONLY });
  const schoolId = actor.schoolId;
  const blocked = await overBudget(
    deps, "offer_review",
    [{ rule: RATE_LIMITS.offerReviewAccount, key: actor.accountId }, { rule: RATE_LIMITS.offerReviewSchool, key: schoolId }],
    { ...actor, schoolId },
  );
  return blocked ?? ok({ ...actor, schoolId });
}

function refusal({ refused, cap }: Refused): Result<never> {
  switch (refused) {
    case "monthly_cap":
      return fail("PRECONDITION_FAILED", { message: `A instituição permite${cap ? ` até ${cap}` : ""} promoções por mês para esta loja, e o limite deste mês já foi usado. Tente no próximo mês ou fale com a instituição.` });
    case "flash_in_past":
      return fail("VALIDATION_FAILED", { message: "O fim da oferta relâmpago já passou.", fields: { endsAt: ["Escolha uma data de fim no futuro."] } });
    case "flash_too_long":
      return fail("VALIDATION_FAILED", { message: `A oferta relâmpago dura no máximo ${FLASH_MAX_DAYS} dias.`, fields: { endsAt: [`A oferta relâmpago dura no máximo ${FLASH_MAX_DAYS} dias.`] } });
    case "event_in_past":
      return fail("VALIDATION_FAILED", { message: "O fim do evento já passou.", fields: { endsAt: ["Escolha uma data de fim no futuro."] } });
    case "event_too_long":
      return fail("VALIDATION_FAILED", { message: `O evento dura no máximo ${EVENT_MAX_DAYS} dias.`, fields: { endsAt: [`O evento dura no máximo ${EVENT_MAX_DAYS} dias.`] } });
    case "offer_type_fixed":
      return fail("PRECONDITION_FAILED", { message: "O tipo de uma oferta não muda depois de criada. Crie uma nova oferta com o outro tipo." });
    case "offer_limit_fixed":
      return fail("VALIDATION_FAILED", { message: "Esse tipo de oferta tem um limite fixo de uso." });
  }
}

/**
 * US7.1 — a store creates an offer for one of its ACTIVE parcerias. Approval follows the school's
 * mode (auto publishes at once, manual waits for the school) and the monthly promotion cap is
 * counted under a lock in the database (D70).
 */
export async function createBenefit(deps: OffersDeps, actor: OfferOwnerActor, raw: Record<string, string>): Promise<Result<{ benefitId: string; approval: ReviewStatus }>> {
  const who = await ownerOf(deps, actor);
  if (!who.success) return who;
  const parsed = benefitInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const input = parsed.data;
  if (!input.partnershipId) return fail("VALIDATION_FAILED", { fields: { partnershipId: ["Escolha a instituição para esta oferta."] } });
  const outcome = await deps.benefits.create(who.data, { ...input, partnershipId: input.partnershipId });
  if (outcome === "partnership_not_found") {
    return fail("VALIDATION_FAILED", { message: "A parceria com esta instituição não está ativa.", fields: { partnershipId: ["Escolha uma instituição com parceria ativa."] } });
  }
  if ("refused" in outcome) return refusal(outcome);
  deps.analytics?.track("offer_created", { offer_type: input.offerType, approval: outcome.approval });
  return ok({ benefitId: outcome.id, approval: outcome.approval });
}

/** Edits an offer of this store. In manual mode an approved offer whose terms change, or any refused one, goes back to review. */
export async function updateBenefit(deps: OffersDeps, actor: OfferOwnerActor, raw: Record<string, string>): Promise<Result<{ approval: ReviewStatus }>> {
  const who = await ownerOf(deps, actor);
  if (!who.success) return who;
  const id = benefitStatusInput.shape.benefitId.safeParse(raw.benefitId);
  if (!id.success) return fail("NOT_FOUND");
  const parsed = benefitInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const outcome = await deps.benefits.update(who.data, id.data, parsed.data);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if ("refused" in outcome) return refusal(outcome);
  return ok({ approval: outcome.approval });
}

/** Pause, resume or archive. An archived offer never comes back: the history keeps it. */
export async function setBenefitStatus(deps: OffersDeps, actor: OfferOwnerActor, raw: Record<string, string>): Promise<Result<{ status: string }>> {
  const who = await ownerOf(deps, actor);
  if (!who.success) return who;
  const parsed = benefitStatusInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const outcome = await deps.benefits.setStatus(who.data, parsed.data.benefitId, parsed.data.status);
  return outcome === "ok" ? ok({ status: parsed.data.status }) : fail("NOT_FOUND");
}

/** US7.1 (manual mode) and moderation in any mode: the coordination approves, or refuses with a reason the store reads. */
export async function reviewBenefit(deps: OffersDeps, actor: ModeratorActor, raw: Record<string, string>): Promise<Result<{ decision: string }>> {
  const who = await moderatorOf(deps, actor);
  if (!who.success) return who;
  const parsed = reviewBenefitInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { benefitId, decision, note } = parsed.data;
  if (decision === "rejected" && note.length < 3) {
    return fail("VALIDATION_FAILED", { message: "Explique o motivo da recusa para a loja entender o que ajustar.", fields: { note: ["Explique o motivo (mínimo 3 caracteres)."] } });
  }
  const outcome = await deps.benefits.review(who.data, benefitId, decision, decision === "rejected" ? note : null);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome === "unchanged") return fail("PRECONDITION_FAILED", { message: "Esta oferta já está nessa situação." });
  deps.analytics?.track("offer_reviewed", { decision });
  return ok({ decision });
}
