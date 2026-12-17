"use server";

import { revalidatePath } from "next/cache";
import {
  decideSlotRelease, dependentDeps, enableDeps, removeDependentAsPlatform, setDependentsEnabled, saveSlotRules, dependentsPlatformActor, slotDeciderActor, slotRequestDeps,
} from "@/modules/dependents";
import { requireActor, type FormState } from "@/modules/identity";
import { adminEditMember, memberEditDeps, platformActor } from "@/modules/membership";
import { adminEditSchool, schoolEditDeps, tenancyActor } from "@/modules/tenancy";
import { formText, formTexts } from "@/shared/kernel/form-data";

const EDIT_FIELDS = ["memberId", "kind", "fullName", "cpf", "birthDate", "email", "phone", "enrollmentCode", "course", "classGroup", "validUntil", "jobTitle", "department", "reason"] as const;

/** D128 — the super admin edits any member of the school in the route; the reason is mandatory and audited. */
export async function adminEditMemberAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = platformActor(await requireActor("admin"));
  const schoolId = formText(data, "schoolId");
  const result = await adminEditMember(memberEditDeps(), actor, schoolId, formTexts(data, EDIT_FIELDS));
  if (result.success) revalidatePath(`/admin/instituicoes/${schoolId}`, "layout");
  return result;
}

const SCHOOL_EDIT_FIELDS = ["schoolId", "kind", "name", "city", "state", "planId", "networkId", "whatsapp", "memberLimit", "slug", "memberCodePrefix", "reason"] as const;

/** D133 - the super admin edits a school as support; the reason is mandatory and audited with the changed fields. */
export async function adminEditSchoolAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = tenancyActor(await requireActor("admin"));
  const result = await adminEditSchool(schoolEditDeps(), actor, formTexts(data, SCHOOL_EDIT_FIELDS));
  if (result.success) revalidatePath(`/admin/instituicoes/${formText(data, "schoolId")}`, "layout");
  return result;
}

/** D144 - the super admin turns dependents on or off for one institution; the reason is mandatory and audited. */
export async function setDependentsEnabledAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = dependentsPlatformActor(await requireActor("admin"));
  const schoolId = formText(data, "schoolId");
  const result = await setDependentsEnabled(enableDeps(), actor, formTexts(data, ["schoolId", "enabled", "waitDays", "limitMonths", "reason"]));
  if (result.success) revalidatePath(`/admin/instituicoes/${schoolId}`, "layout");
  return result;
}

/** D160 - the super admin removes a dependent of the institution as support; the reason is mandatory and audited, the holder is told. */
export async function removeDependentAsPlatformAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = dependentsPlatformActor(await requireActor("admin"));
  const result = await removeDependentAsPlatform(dependentDeps(), actor, formTexts(data, ["schoolId", "memberId", "reason"]));
  if (result.success) revalidatePath(`/admin/instituicoes/${formText(data, "schoolId")}`, "layout");
  return result;
}

/** D160 - the super admin decides a request to free a locked slot of the institution. */
export async function decideSlotReleaseAsPlatformAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = slotDeciderActor(await requireActor("admin"));
  const result = await decideSlotRelease(slotRequestDeps(), actor, formTexts(data, ["schoolId", "requestId", "decision", "reason"]));
  if (result.success) revalidatePath(`/admin/instituicoes/${formText(data, "schoolId")}`, "layout");
  return result;
}

/** D160 - the super admin saves the rules of the slot release form of one institution; the reason is mandatory and audited. */
export async function saveSlotRulesAsPlatformAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = slotDeciderActor(await requireActor("admin"));
  const result = await saveSlotRules(slotRequestDeps(), actor, formTexts(data, ["schoolId", "enabled", "waitDays", "limitMonths", "reason"]));
  if (result.success) revalidatePath(`/admin/instituicoes/${formText(data, "schoolId")}`, "layout");
  return result;
}
