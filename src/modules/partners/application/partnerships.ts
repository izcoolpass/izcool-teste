import { RATE_LIMITS } from "@/modules/security";
import { DEMO_EMAIL_ONLY, isDemoEmail } from "@/shared/domain/demo";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import { inviteStoreInput, partnershipActionInput, transitionFor, type PARTNERSHIP_ACTIONS, type Side } from "../domain/invite";
import { coordinatorOf, overBudget } from "./guards";
import type { PartnerActor, PartnersDeps, PartnershipStatusName, SchoolPartnersActor } from "./ports";

/** The same answer whether the store was new, already known or already partnered (V04, V12). */
const INVITED = { invited: true } as const;
const REFUSED = "Não foi possível convidar este e-mail para uma loja. Use outro endereço.";

/**
 * US6.1 — a school invites a store with three fields. A new e-mail creates the store, its owner
 * account, an ACTIVE parceria and an invite by e-mail (the outbox delivers after commit; nobody sees
 * a link, D71). An e-mail that already owns ONE store only creates a PENDING parceria that store must
 * accept. An e-mail used by anything else is refused without saying what it is.
 */
export async function inviteStore(deps: PartnersDeps, actor: SchoolPartnersActor, raw: Record<string, string>): Promise<Result<typeof INVITED>> {
  const who = await coordinatorOf(deps, actor);
  if (!who.success) return who;
  const parsed = inviteStoreInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const input = parsed.data;
  // D121: the demo only holds fictitious accounts, or the nightly reset would refuse the database.
  if (deps.demo && !isDemoEmail(input.ownerEmail)) return fail("VALIDATION_FAILED", { message: DEMO_EMAIL_ONLY, fields: { ownerEmail: [DEMO_EMAIL_ONLY] } });

  const existing = await deps.invites.ownerLookup(input.ownerEmail);
  if (existing && (existing.status === "suspended" || existing.otherRoles || existing.partnerIds.length > 1)) {
    return fail("VALIDATION_FAILED", { message: REFUSED, fields: { ownerEmail: [REFUSED] } });
  }
  if (existing && existing.partnerIds.length === 1) {
    const outcome = await deps.invites.inviteExisting(existing.partnerIds[0]!, who.data);
    if (outcome === "partner_unavailable") return fail("VALIDATION_FAILED", { message: REFUSED, fields: { ownerEmail: [REFUSED] } });
    return ok(INVITED);
  }

  const accountId = existing?.accountId ?? (await deps.authUsers.ensureUser(input.ownerEmail, input.tradeName));
  if (!accountId) return fail("UNAVAILABLE", { message: "Não foi possível preparar o acesso da loja agora. Tente de novo em instantes." });
  const outcome = await deps.invites.inviteNew(input, { accountId, isNew: !existing, needsInvite: existing?.status !== "active" }, who.data);
  if (outcome === "category_not_found") return fail("VALIDATION_FAILED", { fields: { categoryId: ["Escolha a categoria da lista."] } });
  deps.outbox.deliverSoon();
  return ok(INVITED);
}

const ACTION_NOUN: Record<(typeof PARTNERSHIP_ACTIONS)[number], string> = {
  accept: "aceitar", pause: "pausar", resume: "retomar", end: "encerrar",
};

/**
 * US6.2 — accept, pause, resume or end a parceria. `side` is decided by the profile, never by the
 * form: the store may only accept or pause; resuming and ending belong to the school. The DB guard
 * enforces the same table for this actor and sets the start and end times. Pausing and ending need a
 * reason (D142): in the same transaction a trigger tells the other side in its inbox, with the reason.
 */
async function changePartnership(deps: PartnersDeps, actor: { accountId: string; requestIp: string | null }, side: Side, raw: Record<string, string>): Promise<Result<{ status: PartnershipStatusName }>> {
  const blocked = await overBudget(deps, "partnership_change", [{ rule: RATE_LIMITS.partnershipChangeAccount, key: actor.accountId }], actor);
  if (blocked) return blocked;
  const parsed = partnershipActionInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const { partnershipId, action, reason } = parsed.data;
  const outcome = await deps.partnerships.change(actor, partnershipId, side, (current) => transitionFor(side, current, action), reason);
  if (outcome === "not_found") return fail("NOT_FOUND");
  if (outcome === "refused") return fail("PRECONDITION_FAILED", { message: `Não é possível ${ACTION_NOUN[action]} esta parceria agora.` });
  return ok({ status: outcome.to });
}

export async function changePartnershipAsSchool(deps: PartnersDeps, actor: SchoolPartnersActor, raw: Record<string, string>) {
  if (!actor.schoolId || !actor.isCoordinator) return fail("FORBIDDEN", { message: "Só a coordenação da escola gerencia lojas parceiras." });
  return changePartnership(deps, actor, "school", raw);
}

export async function changePartnershipAsPartner(deps: PartnersDeps, actor: PartnerActor, raw: Record<string, string>) {
  if (!actor.partnerId) return fail("FORBIDDEN", { message: "Só o responsável pela loja responde a uma parceria." });
  return changePartnership(deps, actor, "partner", raw);
}
