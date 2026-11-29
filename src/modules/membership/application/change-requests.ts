import { RATE_LIMITS } from "@/modules/security";
import { clientTerms } from "@/shared/domain/client-terms";
import { parseBirthDate } from "@/shared/domain/date";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { CHANGE_FIELD_NOUN, changeRequestInput, reviewInput, type ChangeField } from "../domain/change-request";
import type { MemberSelf, MembershipActor, MembershipDeps } from "./ports";
import { throttle } from "./throttle";

const REQUEST_RULES = { account: RATE_LIMITS.changeRequestAccount, school: RATE_LIMITS.changeRequestSchool };
const REVIEW_RULES = { account: RATE_LIMITS.memberWriteAccount, school: RATE_LIMITS.memberWriteSchool };

/**
 * US3.4 — a member asks the school to correct the name, CPF or birth date of their OWN card. The card is the
 * active profile's; RLS re-checks it. The requested value is sealed before it reaches the DB.
 */
export async function requestChange(deps: MembershipDeps, self: MemberSelf, raw: { field: string; value: string }): Promise<Result<{ field: ChangeField }>> {
  const { memberId, schoolId } = self;
  if (!memberId || !schoolId) return fail("FORBIDDEN");
  const limited = await throttle(deps, { ...self, schoolId }, REQUEST_RULES, "change_request");
  if (limited) return limited;
  const parsed = changeRequestInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { field, value } = parsed.data;
  // A birth date cannot be in the future. The member has no school session to ask the school its day, so UTC is used (at most a day off).
  if (field === "birth_date" && !parseBirthDate(value, new Date(deps.now()).toISOString().slice(0, 10))) {
    const message = "Informe uma data de nascimento válida (dd/mm/aaaa).";
    return fail("VALIDATION_FAILED", { message, fields: { value: [message] } });
  }
  const outcome = await deps.requests.create({ ...self, memberId, schoolId }, field, deps.requestedValue.seal(value));
  if (outcome === "forbidden") return fail("FORBIDDEN");
  if (outcome === "field_pending") {
    return fail("PRECONDITION_FAILED", { message: `Você já tem um pedido de correção de ${CHANGE_FIELD_NOUN[field]} aguardando a escola. Espere a resposta antes de pedir outro.` });
  }
  if (outcome === "card_inactive") {
    return fail("PRECONDITION_FAILED", { message: "Sua carteirinha não está ativa. Fale com a escola para corrigir seus dados." });
  }
  return ok({ field });
}

/**
 * School staff decide a pending request of their own school. Approval applies the correction to
 * the card in the same transaction; a rejection needs a reason. Both are audited.
 */
export async function reviewChangeRequest(deps: MembershipDeps, actor: MembershipActor, raw: { requestId: string; decision: string; reason: string }): Promise<Result<{ decision: "approve" | "reject" }>> {
  const schoolId = actor.schoolId;
  if (!schoolId) return fail("FORBIDDEN");
  const limited = await throttle(deps, { ...actor, schoolId }, REVIEW_RULES, "member_write");
  if (limited) return limited;
  const parsed = reviewInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const input = parsed.data;

  const outcome = input.decision === "reject"
    ? await deps.requests.reject(schoolId, input.requestId, input.reason, actor)
    : await deps.requests.approve(schoolId, input.requestId, actor, (field, sealed) => {
        const value = deps.requestedValue.open(sealed);
        if (field === "cpf") return { field, cpfDigest: deps.cpf.digest(value), cpfSealed: deps.cpf.seal(value) };
        return field === "birth_date" ? { field, birthDate: value } : { field, fullName: value };
      });
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome === "already_decided") return fail("CONFLICT", { message: "Este pedido já foi decidido por outra pessoa da equipe." });
  if (outcome === "own_card") return fail("FORBIDDEN", { message: "Você não decide pedidos da sua própria carteirinha. Peça a outra pessoa da equipe." });
  if (outcome === "cpf_taken") {
    return fail("CONFLICT", { message: `O CPF pedido já tem carteirinha nesta ${clientTerms(actor.clientKind).org}. Recuse o pedido explicando o motivo ou fale com quem pediu.` });
  }
  return ok({ decision: input.decision });
}
