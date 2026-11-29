import { z } from "zod";
import { canonicalEmail } from "@/shared/domain/email";
import { fail, ok, type Result } from "@/shared/kernel/result";
import { adminPasswordSchema, newEmailSchema, reasonSchema } from "../domain/support";
import { confirmAdmin, openAction, recordSupportEvent } from "./guard";
import type { SupportActor, SupportDeps } from "./ports";

const changeInput = z.object({ accountId: z.uuid(), reason: reasonSchema, adminPassword: adminPasswordSchema, email: newEmailSchema });

const TAKEN = { fields: { email: ["Este e-mail já pertence a outra conta."] } };
const SAME = { fields: { email: ["Este já é o e-mail da conta."] } };

/**
 * D116 — the super admin moves a lost login e-mail. Order: Auth first (confirmed, idempotent), then
 * ONE database transaction (account, cards, audit with masked addresses, sessions, notice to the old
 * address). If the database refuses or fails, Auth goes back to the old address so login and app keep
 * agreeing (a failed revert raises `support.email_desync`). Only then the recovery link goes to the NEW address; it is never shown (D71).
 */
export async function changeEmailAssisted(deps: SupportDeps, actor: SupportActor, raw: Record<string, unknown>): Promise<Result<{ changed: true }>> {
  const opened = await openAction(deps, actor, changeInput, raw);
  if (!opened.success) return opened;
  const { input, target } = opened.data;
  if (target.isSuperAdmin) return fail("PRECONDITION_FAILED", { message: "Contas de super admin não são trocadas por esta tela. Use o script de administração." });
  if (target.status === "invited") return fail("PRECONDITION_FAILED", { message: "Esta conta ainda não foi ativada. A coordenação ou o RH corrige o e-mail do convite pela página da instituição." });
  if (canonicalEmail(input.email) === canonicalEmail(target.email)) return fail("VALIDATION_FAILED", SAME);
  if (await deps.store.emailTaken(input.email, target.id)) return fail("CONFLICT", TAKEN);
  const confirmed = await confirmAdmin(deps, actor, input.adminPassword, "email_change");
  if (!confirmed.success) return confirmed;

  const moved = await deps.auth.setEmail(target.id, input.email);
  if (moved === "taken") return fail("CONFLICT", TAKEN);
  if (moved === "invalid") return fail("VALIDATION_FAILED", { fields: { email: ["Informe um e-mail válido."] } });
  if (moved === "error") return fail("UNAVAILABLE", { message: "Não foi possível trocar o e-mail agora. Tente de novo em instantes." });

  let outcome: Awaited<ReturnType<SupportDeps["store"]["changeEmail"]>>;
  try {
    outcome = await deps.store.changeEmail(target.id, input.email, input.reason, actor);
  } catch (error) {
    await restoreAuthEmail(deps, actor, target.id, target.email);
    throw error;
  }
  if (outcome !== "ok") {
    await restoreAuthEmail(deps, actor, target.id, target.email);
    if (outcome === "taken") return fail("CONFLICT", TAKEN);
    if (outcome === "same") return fail("VALIDATION_FAILED", SAME);
    return fail("NOT_FOUND", { message: "Não encontramos esta conta." });
  }

  await recordSupportEvent(deps, actor, "email_change", target.id);
  await deps.auth.sendRecovery(input.email);
  deps.deliverSoon();
  return ok({ changed: true });
}

/**
 * The revert after a refused or failed database change. If Auth cannot go back (an error answer or an
 * exception) login and app now disagree about the address: that is a `critical` event with the account
 * id only (no address), and nothing here may hide the real refusal.
 */
async function restoreAuthEmail(deps: SupportDeps, actor: SupportActor, accountId: string, previousEmail: string): Promise<void> {
  let restored = false;
  try {
    restored = (await deps.auth.setEmail(accountId, previousEmail)) === "ok";
  } catch {
    // Counted below as a failed revert.
  }
  if (restored) return;
  await deps.events.record({ kind: "support.email_desync", severity: "critical", actorAccountId: actor.accountId, ip: actor.requestIp, metadata: { conta: accountId } });
}
