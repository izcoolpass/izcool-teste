import { z } from "zod";
import { RATE_LIMITS } from "@/modules/security";
import { brand } from "@/shared/config/brand";
import { clientTerms, memberKindWord, type ClientTerms } from "@/shared/domain/client-terms";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { MEMBER_STATUSES, memberInput } from "../domain/member";
import type { MembershipActor, MembershipDeps } from "./ports";
import { throttle } from "./throttle";

const memberLimitMessage = (t: ClientTerms) => `A ${t.org} atingiu o limite de membros ativos do plano. Encerre vínculos antigos ou fale com o ${brand.name} para ampliar o plano.`;

const WRITE_RULES = { account: RATE_LIMITS.memberWriteAccount, school: RATE_LIMITS.memberWriteSchool };
export const PROBE_RULES = { account: RATE_LIMITS.cpfProbeAccount, school: RATE_LIMITS.cpfProbeSchool };

/**
 * US3.1 / US3.2 — school staff register one card holder in their own school. The member code is
 * assigned by the database; the plan cap and the one-card-per-school rule are enforced there too,
 * so a concurrent registration can still be refused after the pre-check below.
 */
export async function createMember(deps: MembershipDeps, actor: MembershipActor, raw: Record<string, string>): Promise<Result<{ memberId: string }>> {
  const schoolId = actor.schoolId;
  if (!schoolId) return fail("FORBIDDEN");
  const scoped = { ...actor, schoolId };
  const limited = await throttle(deps, scoped, WRITE_RULES, "member_write");
  if (limited) return limited;
  const today = await deps.store.schoolToday(schoolId, actor);
  if (!today) return fail("FORBIDDEN");
  const parsed = memberInput(today).safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const input = parsed.data;

  const cpfDigest = deps.cpf.digest(input.cpf);
  const holder = await deps.store.holderByCpf(schoolId, cpfDigest, actor);
  if (holder) {
    // "This CPF is taken" is an answer about a person: it spends the probe budget, which fails closed.
    const probe = await throttle(deps, scoped, PROBE_RULES, "cpf_probe", { failClosed: true });
    if (probe) return probe;
    // D49: a role conflict is refused, never converted into the other kind.
    const t = clientTerms(actor.clientKind);
    const message = holder.kind === input.kind
      ? `Este CPF já tem carteirinha de ${memberKindWord(t, holder.kind)} nesta ${t.org}.`
      : `Este CPF já está cadastrado como ${memberKindWord(t, holder.kind)} nesta ${t.org}. Uma pessoa tem uma carteirinha por ${t.org}.`;
    return fail("CONFLICT", { message, fields: { cpf: [message] } });
  }

  const outcome = await deps.store.insertMember(schoolId, input, { digest: cpfDigest, sealed: deps.cpf.seal(input.cpf) }, actor);
  if (outcome === "member_limit") return fail("PRECONDITION_FAILED", { message: memberLimitMessage(clientTerms(actor.clientKind)) });
  if ("conflicts" in outcome) return fail("CONFLICT", { message: `Alguns dados já estão em uso nesta ${clientTerms(actor.clientKind).org}.`, fields: outcome.conflicts });
  return ok(outcome);
}

const statusInput = z.object({
  memberId: z.uuid(),
  status: z.enum(MEMBER_STATUSES, { error: "Escolha a nova situação." }),
  reason: z.string().trim().min(3, "Explique o motivo (mínimo 3 caracteres).").max(280, "Use no máximo 280 caracteres."),
});

/**
 * Suspend, reactivate or close a card (the dependents of a student follow in the DB, D18).
 * Reactivation counts against the plan cap again.
 */
export async function changeMemberStatus(deps: MembershipDeps, actor: MembershipActor, raw: { memberId: string; status: string; reason: string }): Promise<Result<{ status: string }>> {
  const schoolId = actor.schoolId;
  if (!schoolId) return fail("FORBIDDEN");
  const limited = await throttle(deps, { ...actor, schoolId }, WRITE_RULES, "member_write");
  if (limited) return limited;
  const parsed = statusInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { memberId, status, reason } = parsed.data;
  const outcome = await deps.store.setStatus(schoolId, memberId, status, reason, actor);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome === "invalid_transition") return fail("PRECONDITION_FAILED", { message: "Essa mudança de situação não é permitida para este cadastro." });
  if (outcome === "member_limit") return fail("PRECONDITION_FAILED", { message: memberLimitMessage(clientTerms(actor.clientKind)) });
  if (outcome === "own_card") return fail("FORBIDDEN", { message: "Você não altera a situação da sua própria carteirinha. Peça a outra pessoa da equipe." });
  return ok({ status });
}
