"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { requireActor, type FormState } from "@/modules/identity";
import { applyImport, changeMemberStatus, createMember, editMember, memberEditDeps, issueActivationCodes, membershipActor, membershipDeps, previewImport, revealMemberCpf, revealMemberEmail, revealRequestedCpf, reviewChangeRequest, reviewPhoto, stashCpfSearch, type CodeBatchState, type ImportState } from "@/modules/membership";
import { addGuardian, guardianActor, guardianshipDeps, resendGuardianInvite, revokeGuardian } from "@/modules/guardianship";
import { deliverPendingPush } from "@/modules/notifications";
import { offerModerator, offersDeps, reviewBenefit } from "@/modules/offers";
import { changePartnershipAsSchool, inviteStore, partnersDeps, schoolPartnersActor } from "@/modules/partners";
import { removeSchoolLogo, settingsActor, settingsDeps, updateSchoolSettings, uploadSchoolLogo } from "@/modules/tenancy";
import { formText, formTexts } from "@/shared/kernel/form-data";
import { fail, ok, type Result } from "@/shared/kernel/result";
import { MEMBERS_HREF } from "./_membros/copy";

/** School staff actions. The school always comes from the active profile; hidden fields are only ids. */

const MEMBER_FIELDS = ["kind", "fullName", "cpf", "birthDate", "email", "phone", "enrollmentCode", "course", "classGroup", "validUntil", "jobTitle", "department"] as const;

export async function createMemberAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = membershipActor(await requireActor("escola"));
  const raw = Object.fromEntries(MEMBER_FIELDS.map((f) => [f, formText(data, f)]));
  const result = await createMember(membershipDeps(), actor, raw);
  if (!result.success) return result;
  revalidatePath(MEMBERS_HREF);
  redirect(`${MEMBERS_HREF}/${result.data.memberId}?criado=1` as Route);
}

const EDIT_FIELDS = ["memberId", "kind", "fullName", "cpf", "birthDate", "email", "phone", "enrollmentCode", "course", "classGroup", "validUntil", "jobTitle", "department"] as const;

/** D128 — school staff edit a member of their own school; the success redirect and toast are the form's. */
export async function editMemberAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = membershipActor(await requireActor("escola"));
  const result = await editMember(memberEditDeps(), actor, formTexts(data, EDIT_FIELDS));
  if (result.success) revalidatePath("/instituicao", "layout");
  return result;
}

/** Audited full-CPF reveal; the result goes only to the component that asked for it. */
export async function revealCpfAction(_: Result<{ cpf: string }> | null, data: FormData): Promise<Result<{ cpf: string }>> {
  const actor = membershipActor(await requireActor("escola"));
  return revealMemberCpf(membershipDeps(), actor, { memberId: formText(data, "memberId") });
}

/** Audited reveal of the login e-mail behind a card (D176). */
export async function revealEmailAction(_: Result<{ email: string }> | null, data: FormData): Promise<Result<{ email: string }>> {
  const actor = membershipActor(await requireActor("escola"));
  return revealMemberEmail(membershipDeps(), actor, { memberId: formText(data, "memberId") });
}

/** A full CPF typed in the search goes to a short-lived cookie, never into the URL (INPUT-2). */
export async function stashCpfSearchAction(cpf: string): Promise<Result<{ busca: string }>> {
  const actor = await requireActor("escola");
  return stashCpfSearch(actor.accountId, cpf);
}

/** Audited reveal of the CPF a member asked for (D99), to check it against the document before approving. */
export async function revealRequestedCpfAction(_: Result<{ cpf: string }> | null, data: FormData): Promise<Result<{ cpf: string }>> {
  const actor = membershipActor(await requireActor("escola"));
  return revealRequestedCpf(membershipDeps(), actor, { requestId: formText(data, "requestId") });
}

/** US3.3 — one action for both steps: `intent=preview` (dry run) or `intent=apply` (needs the preview token). */
export async function importMembersAction(_: ImportState, data: FormData): Promise<ImportState> {
  const actor = membershipActor(await requireActor("escola"));
  const upload = data.get("file");
  const file = upload instanceof File ? upload : null;
  if (!file || file.size === 0) return fail("VALIDATION_FAILED", { message: "Escolha o arquivo CSV da planilha.", fields: { file: ["Escolha o arquivo CSV da planilha."] } });
  const request = { kind: formText(data, "kind"), mode: formText(data, "mode"), updateSuspended: formText(data, "updateSuspended"), filename: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
  const deps = membershipDeps();
  if (formText(data, "intent") !== "apply") {
    const result = await previewImport(deps, actor, request);
    return result.success ? ok({ phase: "preview", ...result.data }) : result;
  }
  const result = await applyImport(deps, actor, { ...request, token: formText(data, "token") });
  if (!result.success) return result;
  revalidatePath("/instituicao", "layout");
  return ok({ phase: "applied", ...result.data });
}

export async function changeMemberStatusAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = membershipActor(await requireActor("escola"));
  const result = await changeMemberStatus(membershipDeps(), actor, {
    memberId: formText(data, "memberId"),
    status: formText(data, "status"),
    reason: formText(data, "reason"),
  });
  if (result.success) revalidatePath("/instituicao", "layout");
  return result;
}

/** US3.5 — the plaintext codes go back to the requesting component only, once. */
export async function issueActivationCodesAction(_: CodeBatchState, data: FormData): Promise<CodeBatchState> {
  const actor = membershipActor(await requireActor("escola"));
  return issueActivationCodes(membershipDeps(), actor, {
    kind: formText(data, "kind"),
    classGroup: formText(data, "classGroup"),
    quantity: formText(data, "quantity"),
    replace: formText(data, "replace"),
  });
}

/** US3.4 — approve (applies the correction) or reject with a reason. */
export async function reviewChangeRequestAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = membershipActor(await requireActor("escola"));
  const result = await reviewChangeRequest(membershipDeps(), actor, {
    requestId: formText(data, "requestId"),
    decision: formText(data, "decision"),
    reason: formText(data, "reason"),
  });
  if (result.success) revalidatePath("/instituicao", "layout");
  return result;
}

/** US4.3 — approve in one click or reject with one of the 8 reasons (+ optional note). */
export async function reviewPhotoAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = membershipActor(await requireActor("escola"));
  const result = await reviewPhoto(membershipDeps(), actor, {
    photoId: formText(data, "photoId"),
    decision: formText(data, "decision"),
    reason: formText(data, "reason"),
    note: formText(data, "note"),
  });
  if (result.success) revalidatePath("/instituicao", "layout");
  return result;
}

/** D91 — school configuration. The use cases refuse anyone but the coordination of the active school. */
export async function updateSettingsAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = settingsActor(await requireActor("escola"));
  const raw = { brandColor: formText(data, "brandColor"), valueCaptureMode: formText(data, "valueCaptureMode"), whatsapp: formText(data, "whatsapp"), weeklyPushCap: formText(data, "weeklyPushCap") };
  const result = await updateSchoolSettings(settingsDeps(), actor, raw);
  if (result.success) revalidatePath("/instituicao/configuracoes");
  return result;
}

export async function uploadLogoAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = settingsActor(await requireActor("escola"));
  const file = data.get("logo");
  if (!(file instanceof File) || file.size === 0) return fail("VALIDATION_FAILED", { message: "Escolha o arquivo do logo.", fields: { logo: ["Escolha o arquivo do logo."] } });
  const result = await uploadSchoolLogo(settingsDeps(), actor, new Uint8Array(await file.arrayBuffer()));
  if (result.success) revalidatePath("/instituicao/configuracoes");
  return result;
}

export async function removeLogoAction(): Promise<FormState> {
  const result = await removeSchoolLogo(settingsDeps(), settingsActor(await requireActor("escola")));
  if (result.success) revalidatePath("/instituicao/configuracoes");
  return result;
}

/** US6.1 — the coordination invites a store with three fields. The same answer whatever the e-mail is. */
export async function inviteStoreAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = schoolPartnersActor(await requireActor("escola"));
  const result = await inviteStore(partnersDeps(), actor, { tradeName: formText(data, "tradeName"), ownerEmail: formText(data, "ownerEmail"), categoryId: formText(data, "categoryId") });
  if (result.success) revalidatePath("/instituicao/parceiros");
  return result;
}

/** US6.2 — pause, resume or end a parceria; pausing and ending carry a reason the store reads (D142). */
export async function schoolPartnershipAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = schoolPartnersActor(await requireActor("escola"));
  const result = await changePartnershipAsSchool(partnersDeps(), actor, { partnershipId: formText(data, "partnershipId"), action: formText(data, "action"), reason: formText(data, "reason") });
  if (result.success) revalidatePath("/instituicao", "layout");
  return result;
}

/** D103 — approve an offer or refuse it with a reason the store reads. */
export async function reviewBenefitAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await reviewBenefit(offersDeps(), offerModerator(await requireActor("escola")), { benefitId: formText(data, "benefitId"), decision: formText(data, "decision"), note: formText(data, "note") });
  if (result.success) {
    after(() => deliverPendingPush(100).catch(() => undefined)); // D150: an approval may have queued pushes
    revalidatePath("/instituicao", "layout"); // the list and the mark in the menu
  }
  return result;
}

/** D134 — the school links a responsável to one of its students (active at once, or an invite by e-mail). */
export async function addGuardianAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = guardianActor(await requireActor("escola"));
  const result = await addGuardian(guardianshipDeps(), actor, { memberId: formText(data, "memberId"), fullName: formText(data, "fullName"), email: formText(data, "email"), relationship: formText(data, "relationship") });
  if (result.success) revalidatePath("/instituicao/membros", "layout");
  return result;
}

/** D134 — the school ends a link; the reason is mandatory. */
export async function revokeGuardianAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = guardianActor(await requireActor("escola"));
  const result = await revokeGuardian(guardianshipDeps(), actor, { guardianshipId: formText(data, "guardianshipId"), reason: formText(data, "reason") });
  if (result.success) revalidatePath("/instituicao/membros", "layout");
  return result;
}

/** D134 — resends the invite of a link still waiting. */
export async function resendGuardianAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = guardianActor(await requireActor("escola"));
  const result = await resendGuardianInvite(guardianshipDeps(), actor, { guardianshipId: formText(data, "guardianshipId") });
  if (result.success) revalidatePath("/instituicao/membros", "layout");
  return result;
}
