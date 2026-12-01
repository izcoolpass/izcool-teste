"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { homeOf, requireActor, type FormState } from "@/modules/identity";
import { APP_VERIFICATION_BASE, confirmEnrollment, mfaDeps, recoverAccess, regenerateRecoveryCodes, safeAppNext, startEnrollment, verifyChallenge, type EnrollmentStart } from "@/modules/mfa";
import { requestContext } from "@/shared/infrastructure/http/request-context";
import { formText } from "@/shared/kernel/form-data";
import type { Result } from "@/shared/kernel/result";
import { VERIFICATION_AREAS } from "./areas";

/**
 * D154 second-step actions for every area but the super admin's (which keeps /admin/verificacao, D120).
 * They must work at aal1 (that is their job), so they ask `requireActor` to skip the second-step redirect only.
 */

const atFirstStep = () => requireActor(VERIFICATION_AREAS, { skipAdminMfa: true });
const request = async () => ({ ...(await requestContext()), basePath: APP_VERIFICATION_BASE });

export async function verifyAppChallengeAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = await atFirstStep();
  const result = await verifyChallenge(mfaDeps(), { accountId: actor.accountId }, { code: formText(data, "code") }, await request());
  if (!result.success) {
    if (result.error.code === "PRECONDITION_FAILED") redirect(`${APP_VERIFICATION_BASE}/ativar` as Route);
    return result;
  }
  redirect(safeAppNext(formText(data, "next"), homeOf(actor.profile)) as Route);
}

export async function startAppEnrollmentAction(): Promise<Result<EnrollmentStart>> {
  const actor = await atFirstStep();
  return startEnrollment(mfaDeps(), { accountId: actor.accountId });
}

export async function confirmAppEnrollmentAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = await atFirstStep();
  return confirmEnrollment(mfaDeps(), { accountId: actor.accountId }, { factorId: formText(data, "factorId"), code: formText(data, "code") }, await request());
}

export async function recoverAppAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = await atFirstStep();
  const result = await recoverAccess(mfaDeps(), { accountId: actor.accountId, sessionId: actor.sessionId }, { code: formText(data, "code") }, await request());
  if (!result.success) return result;
  redirect(result.data.redirectTo as Route);
}

/** New recovery codes from "Minha conta": the full gate (aal2, since the second step is on for this account). */
export async function regenerateAppCodesAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = await requireActor(VERIFICATION_AREAS);
  const result = await regenerateRecoveryCodes(mfaDeps(), { accountId: actor.accountId }, { code: formText(data, "code") }, await request());
  if (result.success) revalidatePath(`${homeOf(actor.profile)}/conta`);
  return result;
}
