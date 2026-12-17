"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireSession, type FormState } from "@/modules/identity";
import { acceptRoleInvitation, declineRoleInvitation, roleInvitationDeps } from "@/modules/tenancy";
import { serverEnv } from "@/shared/infrastructure/env";
import { IMPERSONATING_HEADER, IMPERSONATION_COOKIE, readImpersonationCookie } from "@/shared/infrastructure/http/impersonation-cookie";
import { requestContext } from "@/shared/infrastructure/http/request-context";
import { formText } from "@/shared/kernel/form-data";

/** D175 — the invited person answers. The account comes from the session, never from the form; support mode (D157) never answers for anyone. */
async function invitee() {
  const state = await requireSession();
  if (state.kind === "suspended") redirect("/acesso-negado?motivo=conta-suspensa");
  if (state.kind === "invited") redirect("/convite");
  const viewing = (await headers()).get(IMPERSONATING_HEADER) === "1" || readImpersonationCookie((await cookies()).get(IMPERSONATION_COOKIE)?.value, serverEnv().COOKIE_KEYS) !== null;
  if (viewing) redirect("/acesso-negado?motivo=modo-suporte");
  return { accountId: state.claims.accountId, requestIp: (await requestContext()).ip };
}

export async function acceptRoleInvitationAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await acceptRoleInvitation(roleInvitationDeps(), await invitee(), { invitationId: formText(data, "invitationId") });
  if (!result.success) return result;
  redirect("/escolher-perfil");
}

export async function declineRoleInvitationAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await declineRoleInvitation(roleInvitationDeps(), await invitee(), { invitationId: formText(data, "invitationId") });
  if (result.success) revalidatePath("/convites");
  return result;
}
