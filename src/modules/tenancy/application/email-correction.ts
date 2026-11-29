import { DEMO_EMAIL_ONLY, isDemoEmail } from "@/shared/domain/demo";
import { canonicalEmail } from "@/shared/domain/email";
import { fail, ok, type Result } from "@/shared/kernel/result";
import type { AuthUsers, CoordinatorAccount, OutboxKick } from "./ports";

const EMAIL_TAKEN = { fields: { email: ["Este e-mail já pertence a outra conta. Use outro endereço."] } };

export interface EmailCorrection {
  deps: { authUsers: AuthUsers; outbox: OutboxKick; demo?: boolean; accountByEmail: (email: string) => Promise<CoordinatorAccount> };
  accountId: string;
  email: string;
  /** Shown when the account holds other access, so its e-mail is not this scope's to change. */
  sharedMessage: string;
  current: () => Promise<{ email: string } | "not_invited" | "shared">;
  replace: () => Promise<"ok" | "not_invited" | "taken">;
}

/**
 * D113 — fixes a mistyped administrator e-mail before the account is activated. Auth is moved first
 * (outside the transaction, idempotent, so a retry converges); then one transaction updates the
 * account, retires the old invite and queues a new one. The new invite replaces the Auth token, so
 * a link sent to the wrong address stops working once it is delivered.
 */
export async function correctInvitedEmail({ deps, accountId, email, sharedMessage, current, replace }: EmailCorrection): Promise<Result<{ queued: true }>> {
  if (deps.demo && !isDemoEmail(email)) return fail("VALIDATION_FAILED", { message: DEMO_EMAIL_ONLY, fields: { email: [DEMO_EMAIL_ONLY] } }); // D121

  const target = await current();
  if (target === "not_invited") return fail("PRECONDITION_FAILED", { message: "Só é possível corrigir o e-mail antes de a pessoa ativar a conta." });
  if (target === "shared") return fail("PRECONDITION_FAILED", { message: sharedMessage });
  // D114: the same inbox (Gmail dots / +tag) is the same e-mail.
  if (canonicalEmail(target.email) === canonicalEmail(email)) return fail("VALIDATION_FAILED", { fields: { email: ["É o mesmo e-mail de agora. Para mandar de novo, use Reenviar convite."] } });

  if (await deps.accountByEmail(email)) return fail("CONFLICT", EMAIL_TAKEN);
  const moved = await deps.authUsers.changeEmail(accountId, email);
  if (moved === "taken") return fail("CONFLICT", EMAIL_TAKEN);
  if (moved === "invalid") return fail("VALIDATION_FAILED", { fields: { email: ["Informe um e-mail válido."] } });
  if (moved === "error") return fail("UNAVAILABLE", { message: "Não foi possível trocar o e-mail agora. Tente de novo em instantes." });

  let outcome: Awaited<ReturnType<EmailCorrection["replace"]>>;
  try {
    outcome = await replace();
  } catch (error) {
    await restoreAuthEmail(deps.authUsers, accountId, target.email);
    throw error;
  }
  if (outcome !== "ok") await restoreAuthEmail(deps.authUsers, accountId, target.email);
  if (outcome === "taken") return fail("CONFLICT", EMAIL_TAKEN);
  if (outcome === "not_invited") return fail("PRECONDITION_FAILED", { message: "Só é possível corrigir o e-mail antes de a pessoa ativar a conta." });
  deps.outbox.deliverSoon();
  return ok({ queued: true });
}

/**
 * Auth already moved but the app refused: put Auth back so login and app keep agreeing. Best effort:
 * a failure here is logged (codes only) by the Auth adapter and never hides the original failure.
 */
async function restoreAuthEmail(authUsers: AuthUsers, accountId: string, previousEmail: string): Promise<void> {
  try {
    await authUsers.changeEmail(accountId, previousEmail);
  } catch {
    // The adapter logs its own failures; an exception must not mask the refusal being reported.
  }
}
