import { areaOf, impersonableProfiles, profileKey, profileLabel } from "@/modules/identity";
import { AREA_HOME } from "@/shared/domain/access";
import { fail, ok, type Result } from "@/shared/kernel/result";
import { startViewSchema, type ViewableProfile } from "../domain/impersonation";
import { confirmAdmin, openAction, recordSupportEvent } from "./guard";
import type { SupportActor, SupportDeps, SupportTarget } from "./ports";

/** Only an active, non-admin account can be viewed (the database refuses the rest too). */
const viewable = (target: SupportTarget) => target.status === "active" && !target.isSuperAdmin;

/** Profiles the dialog may offer for this account; empty hides the button. Super admin only. */
export async function viewableProfiles(deps: SupportDeps, actor: SupportActor, accountId: string): Promise<ViewableProfile[]> {
  if (!actor.isSuperAdmin || accountId === actor.accountId) return [];
  const target = await deps.store.target(accountId);
  if (!target || !viewable(target)) return [];
  const profiles = impersonableProfiles(await deps.impersonation.profilesOf(accountId));
  return profiles.map((p) => ({ key: profileKey(p), label: `${profileLabel(p)} · ${p.scopeName}` }));
}

/**
 * D157 — opens a read-only support-mode window (30 minutes) on one profile of the account: super admin, reason and
 * the admin's own password as in D117. The window and its audit row are one transaction (SQL function); the caller
 * sets the cookie and goes to `redirectTo`. Nobody is notified and no session is created for the person.
 */
export async function startSupportView(
  deps: SupportDeps,
  actor: SupportActor,
  sessionId: string,
  raw: Record<string, unknown>,
): Promise<Result<{ windowId: string; redirectTo: string }>> {
  const opened = await openAction(deps, actor, startViewSchema, raw);
  if (!opened.success) return opened;
  const { input, target } = opened.data;
  if (target.id === actor.accountId) return fail("PRECONDITION_FAILED", { message: "Você não pode ver como você mesma." });
  if (target.status !== "active") return fail("PRECONDITION_FAILED", { message: "Só dá para ver como uma conta ativa." });
  if (target.isSuperAdmin) return fail("PRECONDITION_FAILED", { message: "Não dá para ver como outra pessoa da administração." });
  const profile = impersonableProfiles(await deps.impersonation.profilesOf(target.id)).find((p) => profileKey(p) === input.profileKey);
  if (!profile) return fail("VALIDATION_FAILED", { fields: { profileKey: ["Esse perfil não está mais disponível."] } });
  const confirmed = await confirmAdmin(deps, actor, input.adminPassword, "impersonation_start");
  if (!confirmed.success) return confirmed;

  const windowId = await deps.impersonation.start({ accountId: actor.accountId, sessionId, requestIp: actor.requestIp }, target.id, input.profileKey, input.reason);
  await recordSupportEvent(deps, actor, "impersonation_start", target.id, { perfil: input.profileKey });
  return ok({ windowId, redirectTo: AREA_HOME[areaOf(profile)] });
}
