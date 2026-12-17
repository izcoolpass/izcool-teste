"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import {
  acceptInvite,
  accountProfileDeps,
  changePassword,
  completeActivation,
  confirmEmailLink,
  demoLogin,
  endSession,
  identityDeps,
  login,
  requestEmailChange,
  requestRecovery,
  requireActor,
  sessionState,
  resetPassword,
  selectProfile,
  startActivation,
  updateAccountProfile,
  type FormState,
} from "@/modules/identity";
import { counterDeps, endShift } from "@/modules/counter";
import { accountClosureDeps, accountDeletionDeps, confirmAccountDeletion, discardHouseholdDrafts, requestAccountClosure, requestAccountDeletionCode, withdrawAccountClosure } from "@/modules/membership";
import { AREAS } from "@/shared/domain/access";
import { serverEnv } from "@/shared/infrastructure/env";
import { currentHostKind } from "@/shared/infrastructure/http/current-host";
import { IMPERSONATING_HEADER } from "@/shared/infrastructure/http/impersonation-cookie";
import { log } from "@/shared/infrastructure/logger";
import { requestContext } from "@/shared/infrastructure/http/request-context";
import { formChecked, formText } from "@/shared/kernel/form-data";
import { ok, type Result } from "@/shared/kernel/result";

/**
 * Thin adapters: FormData → use case → Result, or a redirect on success. No logic lives here.
 * Every action re-derives the caller from the request (never from hidden fields).
 */

/** Link-born steps: a revoked session or a suspended account leaves the form, as `requireSession` does (AUTH-7). */
function leaveOnDeadSession(result: Result<unknown>): void {
  if (result.success) return;
  if (result.error.code === "UNAUTHENTICATED") redirect("/login?motivo=sessao-encerrada");
  if (result.error.code === "FORBIDDEN") redirect("/acesso-negado?motivo=conta-suspensa");
}

export async function loginAction(_: FormState, data: FormData): Promise<FormState> {
  // D119: signing in on the admin address lands on /admin; a non-admin account then ends on /acesso-negado.
  const fallback = (await currentHostKind()) === "admin" ? "/admin" : null;
  const result = await login(
    identityDeps(),
    { identifier: formText(data, "identifier"), password: formText(data, "password"), remember: formChecked(data, "remember"), next: formText(data, "next") || fallback },
    await requestContext(),
  );
  if (!result.success) return result;
  redirect(result.data.redirectTo as Route);
}

/** D121: one-click demo sign-in. Only the persona key is read; the use case refuses when demo mode is off. */
export async function demoLoginAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await demoLogin(identityDeps(), { persona: formText(data, "persona") }, await requestContext());
  if (!result.success) return result;
  redirect(result.data.redirectTo as Route);
}

export async function recoveryAction(_: FormState, data: FormData): Promise<FormState> {
  return requestRecovery(identityDeps(), { identifier: formText(data, "identifier") }, await requestContext());
}

export async function resetPasswordAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await resetPassword(identityDeps(), { password: formText(data, "password"), passwordConfirm: formText(data, "passwordConfirm") }, await requestContext());
  leaveOnDeadSession(result);
  if (!result.success) return result;
  redirect(result.data.redirectTo as Route);
}

export async function acceptInviteAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await acceptInvite(
    identityDeps(),
    { password: formText(data, "password"), passwordConfirm: formText(data, "passwordConfirm"), acceptTerms: formChecked(data, "acceptTerms") },
    await requestContext(),
  );
  leaveOnDeadSession(result);
  if (!result.success) return result;
  redirect(result.data.redirectTo as Route);
}

export async function activationAction(_: FormState, data: FormData): Promise<FormState> {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: serverEnv().DEFAULT_TIME_ZONE }).format(new Date());
  return startActivation(
    identityDeps(),
    { code: formText(data, "code"), cpf: formText(data, "cpf"), birthDate: formText(data, "birthDate"), email: formText(data, "email") },
    await requestContext(),
    today,
  );
}

export async function completeActivationAction(_: FormState): Promise<FormState> {
  const result = await completeActivation(identityDeps(), await requestContext());
  leaveOnDeadSession(result);
  if (!result.success) return result;
  redirect(result.data.redirectTo as Route);
}

export async function confirmLinkAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await confirmEmailLink(identityDeps(), { tokenHash: formText(data, "tokenHash"), type: formText(data, "type") }, await requestContext());
  if (result.success) redirect(result.data.redirectTo as Route);
  if (result.error.code === "RATE_LIMITED") redirect(`/muitas-tentativas?espera=${result.error.retryAfterSeconds ?? 60}`);
  redirect("/link-expirado");
}

export async function selectProfileAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await selectProfile(formText(data, "profile"), formText(data, "next") || null);
  if (!result.success) return result;
  redirect(result.data.redirectTo as Route);
}

export async function changePasswordAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = await requireActor(AREAS);
  const result = await changePassword(
    identityDeps(),
    { currentPassword: formText(data, "currentPassword"), password: formText(data, "password"), passwordConfirm: formText(data, "passwordConfirm") },
    { accountId: actor.accountId, email: actor.email },
    await requestContext(),
  );
  return result.success ? ok(result.data) : result;
}

/** D115 — own login e-mail: needs the current password; Auth mails a link to the new address. */
export async function requestEmailChangeAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = await requireActor(AREAS);
  const result = await requestEmailChange(
    identityDeps(),
    { accountId: actor.accountId, email: actor.email, requestIp: actor.requestIp },
    { email: formText(data, "email"), currentPassword: formText(data, "currentPassword") },
  );
  return result.success ? ok(result.data) : result;
}

/** The person's own name and phone. The caller is the session, never a field of the form. */
export async function updateAccountProfileAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = await requireActor(AREAS);
  const result = await updateAccountProfile(accountProfileDeps(), { accountId: actor.accountId, requestIp: actor.requestIp }, { fullName: formText(data, "fullName"), phone: formText(data, "phone") });
  if (!result.success) return result;
  revalidatePath("/", "layout"); // the name is in the footer of every shell
  return ok(result.data);
}

/** Reads who is signing out BEFORE the session ends, and discards that login's photo drafts after the response. Never fails the logout. */
async function scheduleDraftDiscard(): Promise<void> {
  try {
    const state = await sessionState(); // never requireActor: it redirects
    if (state.kind === "anonymous" || state.kind === "revoked" || (await headers()).get(IMPERSONATING_HEADER) === "1") return; // support mode is read only
    const { accountId } = state.claims;
    after(() => discardHouseholdDrafts(accountId).catch((e: unknown) => log.warn("photo draft discard at logout failed", { reason: e instanceof Error ? e.message : "unknown" })));
  } catch (e) {
    log.warn("photo draft discard was not scheduled", { reason: e instanceof Error ? e.message : "unknown" });
  }
}

export async function signOutAction(): Promise<FormState> {
  await scheduleDraftDiscard(); // D177: unsent photo previews do not outlive the session
  // A store's shift must not outlive the session on a shared tablet (the cookie names an attendant).
  await endShift(counterDeps());
  await endSession();
  redirect("/login");
}

/** D148 — step 1 of "Excluir conta": a code to the account's own e-mail. */
export async function requestAccountDeletionCodeAction(): Promise<FormState> {
  const actor = await requireActor(AREAS);
  return requestAccountDeletionCode(accountDeletionDeps(), { accountId: actor.accountId, requestIp: actor.requestIp });
}

/** D148 — step 2: the right code erases the account; the person lands on the login page, signed out. */
export async function confirmAccountDeletionAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = await requireActor(AREAS);
  const result = await confirmAccountDeletion(accountDeletionDeps(), { accountId: actor.accountId, requestIp: actor.requestIp }, { code: formText(data, "code") });
  if (!result.success) return result;
  await endShift(counterDeps());
  redirect("/login?motivo=conta-excluida");
}

/** D161 — a staff account (D148 refuses it) asks the team to close it; one e-mail to support and the alert list. */
export async function requestAccountClosureAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = await requireActor(AREAS);
  const result = await requestAccountClosure(accountClosureDeps(), { accountId: actor.accountId, requestIp: actor.requestIp }, {
    contactName: formText(data, "contactName"),
    contactEmail: formText(data, "contactEmail"),
    contactPhone: formText(data, "contactPhone"),
    bestTime: formText(data, "bestTime"),
    message: formText(data, "message"),
  });
  if (!result.success) return result;
  revalidatePath("/", "layout"); // every area has its own account page (the request date shows there)
  return ok(result.data);
}

/** D163 — takes back the person's own open request; the actor comes from the session, never from input. */
export async function withdrawAccountClosureAction(): Promise<FormState> {
  const actor = await requireActor(AREAS);
  const result = await withdrawAccountClosure(accountClosureDeps(), { accountId: actor.accountId, requestIp: actor.requestIp });
  if (result.success) revalidatePath("/", "layout");
  return result;
}
