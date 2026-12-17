"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActor, type FormState } from "@/modules/identity";
import { eraseMember, erasureActor, erasureDeps, runRetention, type RetentionReport } from "@/modules/membership";
import { changePartnerStatus, partnerStatusStore } from "@/modules/partners";
import { addManager, changeSchoolStatus, correctCoordinatorEmail, createSchool, networkDeps, resendCoordinatorInvite, resendRoleInvitation, revokeInvite, roleInvitationDeps, tenancyActor, tenancyDeps } from "@/modules/tenancy";
import { formText } from "@/shared/kernel/form-data";
import type { Result } from "@/shared/kernel/result";

/** Super admin actions. Each one re-derives the actor; hidden fields are only identifiers. */

export async function createSchoolAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const fields = ["name", "slug", "memberCodePrefix", "planId", "city", "state", "networkId", "whatsapp", "coordinatorName", "coordinatorEmail"] as const;
  const raw = Object.fromEntries(fields.map((f) => [f, formText(data, f)])) as Record<(typeof fields)[number], string>;
  const result = await createSchool(tenancyDeps(), actor, raw);
  if (!result.success) return result;
  revalidatePath("/admin");
  redirect(`/admin/instituicoes/${result.data.schoolId}?criada=1` as Route);
}

export async function changeSchoolStatusAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const schoolId = formText(data, "schoolId");
  const result = await changeSchoolStatus(tenancyDeps(), actor, { schoolId, status: formText(data, "status"), reason: formText(data, "reason") });
  if (result.success) revalidatePath(`/admin/instituicoes/${schoolId}`);
  return result;
}

export async function resendInviteAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const schoolId = formText(data, "schoolId");
  const result = await resendCoordinatorInvite(tenancyDeps(), actor, { schoolId, accountId: formText(data, "accountId") });
  if (result.success) revalidatePath(`/admin/instituicoes/${schoolId}`);
  return result;
}

export async function correctCoordinatorEmailAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const schoolId = formText(data, "schoolId");
  const result = await correctCoordinatorEmail(tenancyDeps(), actor, { schoolId, accountId: formText(data, "accountId"), email: formText(data, "email") });
  if (result.success) revalidatePath(`/admin/instituicoes/${schoolId}`);
  return result;
}

/** D165 — another person in charge of an institution or a store. */
export async function addManagerAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const raw = { scope: formText(data, "scope"), scopeId: formText(data, "scopeId"), adminName: formText(data, "adminName"), adminEmail: formText(data, "adminEmail") };
  const result = await addManager(networkDeps(), actor, raw);
  if (result.success) revalidatePath(raw.scope === "partner" ? `/admin/parceiros/${raw.scopeId}` : `/admin/instituicoes/${raw.scopeId}`);
  return result;
}

const SCOPE_PAGE = { network: "/admin/redes", school: "/admin/instituicoes", partner: "/admin/parceiros" } as const;
const pageOf = (scope: string, scopeId: string) => `${SCOPE_PAGE[scope as keyof typeof SCOPE_PAGE] ?? "/admin"}/${scopeId}`;

/** D175 — resend a pending role invitation (network, institution or store; the scope only tells which page to refresh). */
export async function resendRoleInvitationAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const result = await resendRoleInvitation(roleInvitationDeps(), actor, { invitationId: formText(data, "invitationId") });
  if (result.success) revalidatePath(pageOf(formText(data, "scope"), formText(data, "scopeId")));
  return result;
}

/** D175 — cancel a pending invitation, or the invite of an account never activated. */
export async function revokeInviteAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const raw = { scope: formText(data, "scope"), scopeId: formText(data, "scopeId"), accountId: formText(data, "accountId") };
  const result = await revokeInvite(roleInvitationDeps(), actor, raw);
  if (result.success) revalidatePath(pageOf(raw.scope, raw.scopeId));
  return result;
}

export async function changePartnerStatusAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = await requireActor("admin");
  const result = await changePartnerStatus(
    partnerStatusStore({ accountId: actor.accountId, requestIp: actor.requestIp ?? undefined }),
    tenancyActor(actor),
    { partnerId: formText(data, "partnerId"), status: formText(data, "status"), reason: formText(data, "reason") },
  );
  if (result.success) revalidatePath("/admin", "layout"); // the list and the mark in the menu
  return result;
}

/** D100 — erases every card past its retention (at most one batch per click). */
export async function runRetentionAction(): Promise<Result<RetentionReport>> {
  const actor = erasureActor(await requireActor("admin"));
  const result = await runRetention(erasureDeps(), actor);
  if (result.success) revalidatePath("/admin/seguranca/retencao");
  return result;
}

/** D100 — a data-subject request: one card by its code, with the justification for the audit. */
export async function eraseMemberAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = erasureActor(await requireActor("admin"));
  const result = await eraseMember(erasureDeps(), actor, {
    memberCode: formText(data, "memberCode"), reason: formText(data, "reason"), justification: formText(data, "justification"),
  });
  if (result.success) revalidatePath("/admin/seguranca/retencao");
  return result;
}
