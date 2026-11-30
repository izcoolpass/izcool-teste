import { z } from "zod";
import { formatWait, RATE_LIMITS, type RateLimiter, type RateRule, type SecurityEventSink } from "@/modules/security";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";
import type { ErasedAccounts, PhotoFiles } from "./ports";

/** Why an account cannot delete itself here: a staff/admin/store role, or a card of someone under 18. */
export type DeletionBlocker = "has_role" | "minor";

export type ConfirmDeletionOutcome = "wrong" | "expired" | DeletionBlocker | { erased: number; photoPaths: string[]; accountIds: string[] };

export interface AccountDeletionStore {
  blocker(accountId: string): Promise<DeletionBlocker | null>;
  /** Replaces any pending code (valid 15 min, 5 tries) and returns where to send it. */
  saveCode(accountId: string, codeDigest: string): Promise<{ email: string; fullName: string }>;
  /**
   * ONE transaction: a wrong code counts a try (the 5th kills it); the right one runs
   * `app_private.erase_own_account`, which re-checks the blockers and erases every card of the account.
   */
  confirm(accountId: string, codeDigest: string, requestIp: string | null): Promise<ConfirmDeletionOutcome>;
}

export interface AccountDeletionDeps {
  store: AccountDeletionStore;
  newCode(): string;
  codeDigest(code: string): string;
  /** Sends the code to the account's own e-mail; false when the mail could not go out. */
  sendCode(to: { email: string; fullName: string }, code: string): Promise<boolean>;
  photoFiles: Pick<PhotoFiles, "remove">;
  accounts: ErasedAccounts;
  endSession(): Promise<void>;
  limiter: RateLimiter;
  events: SecurityEventSink;
}

export interface DeletionActor {
  accountId: string;
  requestIp: string | null;
}

const BLOCKED: Record<DeletionBlocker, string> = {
  has_role: "Sua conta tem acesso de equipe (escola, rede, loja ou plataforma). Peça para quem administra esse acesso removê-lo; depois a exclusão fica disponível aqui.",
  minor: "Quem tem menos de 18 anos pede a exclusão ao responsável ou à instituição.",
};

const codeInput = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Digite os 6 números do código.") });

async function throttle(deps: AccountDeletionDeps, actor: DeletionActor, rule: RateRule): Promise<Result<never> | null> {
  const verdict = await deps.limiter.hit([{ rule, key: actor.accountId }]);
  if (verdict.allowed) return null;
  await deps.events.record({ kind: "rate_limit.account_deletion", severity: "warning", statusCode: 429, actorAccountId: actor.accountId, ip: actor.requestIp });
  return fail("RATE_LIMITED", { message: `Muitas tentativas. Aguarde ${formatWait(verdict.retryAfterSeconds)} e tente de novo.`, retryAfterSeconds: verdict.retryAfterSeconds });
}

/** D148 — what the account page shows: the form, or why this account cannot delete itself here. */
export async function accountDeletionBlocker(deps: Pick<AccountDeletionDeps, "store">, actor: DeletionActor): Promise<{ blocked: string | null }> {
  const blocker = await deps.store.blocker(actor.accountId);
  return { blocked: blocker ? BLOCKED[blocker] : null };
}

/** D148 — step 1: a 6-digit code goes to the account's own e-mail. Only its HMAC is stored. */
export async function requestAccountDeletionCode(deps: AccountDeletionDeps, actor: DeletionActor): Promise<Result<{ sent: true }>> {
  const blocker = await deps.store.blocker(actor.accountId);
  if (blocker) return fail("PRECONDITION_FAILED", { message: BLOCKED[blocker] });
  const limited = await throttle(deps, actor, RATE_LIMITS.accountDeletionCode);
  if (limited) return limited;
  const code = deps.newCode();
  const to = await deps.store.saveCode(actor.accountId, deps.codeDigest(code));
  if (!(await deps.sendCode(to, code))) return fail("UNAVAILABLE", { message: "Não conseguimos enviar o e-mail agora. Tente de novo em alguns minutos." });
  return ok({ sent: true });
}

/**
 * D148 — step 2: the right code erases every card of the account (tombstone, history kept without the
 * code, dependents go too), then the photo files, the session and the login itself.
 */
export async function confirmAccountDeletion(deps: AccountDeletionDeps, actor: DeletionActor, raw: { code: string }): Promise<Result<{ deleted: true }>> {
  const parsed = codeInput.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const limited = await throttle(deps, actor, RATE_LIMITS.accountDeletionConfirm);
  if (limited) return limited;
  const outcome = await deps.store.confirm(actor.accountId, deps.codeDigest(parsed.data.code), actor.requestIp);
  if (outcome === "wrong") return fail("VALIDATION_FAILED", { message: "Código errado.", fields: { code: ["Código errado. Confira o e-mail mais recente."] } });
  if (outcome === "expired") return fail("PRECONDITION_FAILED", { message: "O código venceu ou foi usado demais. Peça um novo." });
  if (outcome === "has_role" || outcome === "minor") return fail("PRECONDITION_FAILED", { message: BLOCKED[outcome] });

  // The rows are gone; what fails from here is reported by the existing erasure tooling, never undone.
  if (outcome.photoPaths.length > 0) await deps.photoFiles.remove(outcome.photoPaths).catch(() => undefined);
  await deps.endSession().catch(() => undefined);
  const failed = await deps.accounts.remove([...outcome.accountIds, actor.accountId]).catch(() => outcome.accountIds.length + 1);
  if (failed > 0) await deps.events.record({ kind: "account_deletion.auth_pending", severity: "warning", actorAccountId: actor.accountId, message: `${failed} login(s) ficaram no Auth depois da exclusão da conta.` });
  return ok({ deleted: true });
}
