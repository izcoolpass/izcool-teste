import { z } from "zod";
import { RATE_LIMITS } from "@/modules/security";
import { formatCpf } from "@/shared/domain/cpf";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { PROBE_RULES } from "./members";
import type { MembershipActor, MembershipDeps } from "./ports";
import { throttle } from "./throttle";

const REVEAL_RULES = { account: RATE_LIMITS.cpfRevealAccount, school: RATE_LIMITS.cpfRevealSchool };

const revealInput = z.object({ memberId: z.uuid() });

/**
 * The full CPF of one card in the actor's school, for fixing records. Every reveal is audited in
 * the same transaction that reads it, and the limit fails closed. Lists and cards stay masked.
 */
export async function revealMemberCpf(deps: MembershipDeps, actor: MembershipActor, raw: { memberId: string }): Promise<Result<{ cpf: string }>> {
  const schoolId = actor.schoolId;
  if (!schoolId) return fail("FORBIDDEN");
  const parsed = revealInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const limited = await throttle(deps, { ...actor, schoolId }, REVEAL_RULES, "cpf_reveal", { failClosed: true });
  if (limited) return limited;
  const sealed = await deps.store.revealCpf(schoolId, parsed.data.memberId, actor);
  if (!sealed) return fail("NOT_FOUND");
  return ok({ cpf: formatCpf(deps.cpf.open(sealed)) });
}

const EMAIL_REVEAL_RULES = { account: RATE_LIMITS.emailRevealAccount, school: RATE_LIMITS.emailRevealSchool };

/** D176: the login e-mail of the person behind one card, for support. Same audit and fail-closed budget as the CPF reveal. */
export async function revealMemberEmail(deps: MembershipDeps, actor: MembershipActor, raw: { memberId: string }): Promise<Result<{ email: string }>> {
  const schoolId = actor.schoolId;
  if (!schoolId) return fail("FORBIDDEN");
  const parsed = revealInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const limited = await throttle(deps, { ...actor, schoolId }, EMAIL_REVEAL_RULES, "email_reveal", { failClosed: true });
  if (limited) return limited;
  const email = await deps.store.revealEmail(schoolId, parsed.data.memberId, actor);
  if (!email) return fail("NOT_FOUND");
  return ok({ email });
}

const requestRevealInput = z.object({ requestId: z.uuid() });

/**
 * The full CPF a member asked to put on their card (D88), so staff can check it against the document
 * before approving (D99). Same budget and audit as the card's own CPF; only pending CPF requests.
 */
export async function revealRequestedCpf(deps: MembershipDeps, actor: MembershipActor, raw: { requestId: string }): Promise<Result<{ cpf: string }>> {
  const schoolId = actor.schoolId;
  if (!schoolId) return fail("FORBIDDEN");
  const parsed = requestRevealInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const limited = await throttle(deps, { ...actor, schoolId }, REVEAL_RULES, "cpf_reveal", { failClosed: true });
  if (limited) return limited;
  const sealed = await deps.requests.revealRequestedCpf(schoolId, parsed.data.requestId, actor);
  if (!sealed) return fail("NOT_FOUND");
  return ok({ cpf: formatCpf(deps.requestedValue.open(sealed)) });
}

/**
 * A full-CPF search answers "is this person registered here?". It spends the probe budget (fails
 * closed); when refused, the list falls back to name and code search only.
 */
export async function authorizeCpfSearch(deps: MembershipDeps, actor: MembershipActor): Promise<boolean> {
  const schoolId = actor.schoolId;
  if (!schoolId) return false;
  return (await throttle(deps, { ...actor, schoolId }, PROBE_RULES, "cpf_probe", { failClosed: true })) === null;
}
