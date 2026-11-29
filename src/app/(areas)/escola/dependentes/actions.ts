"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { decideDependent, dependentDeps, dependentsStaffActor, inviteDependentAccess, reactivateDependent, removeDependentAsStaff } from "@/modules/dependents";
import { formTexts } from "@/shared/kernel/form-data";

/** D144 — coordination (RH) and secretaria decide. The school comes from the active profile, never from the form. */

export async function decideDependentAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = dependentsStaffActor(await requireActor("escola"));
  const result = await decideDependent(dependentDeps(), actor, formTexts(data, ["memberId", "decision", "reason"]));
  if (result.success) revalidatePath("/escola", "layout");
  return result;
}

export async function removeDependentAsStaffAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = dependentsStaffActor(await requireActor("escola"));
  const result = await removeDependentAsStaff(dependentDeps(), actor, formTexts(data, ["memberId", "reason"]));
  if (result.success) revalidatePath("/escola", "layout");
  return result;
}

export async function reactivateDependentAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = dependentsStaffActor(await requireActor("escola"));
  const result = await reactivateDependent(dependentDeps(), actor, formTexts(data, ["memberId"]));
  if (result.success) revalidatePath("/escola", "layout");
  return result;
}

export async function inviteDependentAccessAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = dependentsStaffActor(await requireActor("escola"));
  const result = await inviteDependentAccess(dependentDeps(), actor, formTexts(data, ["memberId", "email"]));
  if (result.success) revalidatePath("/escola", "layout");
  return result;
}
