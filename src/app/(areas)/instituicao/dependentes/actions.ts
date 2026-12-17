"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import {
  decideDependent, decideSlotRelease, dependentDeps, dependentsStaffActor, inviteDependentAccess, reactivateDependent, removeDependentAsStaff, saveSlotRules,
  slotDeciderActor, slotRequestDeps,
} from "@/modules/dependents";
import { formTexts } from "@/shared/kernel/form-data";

/** D144 — coordination (RH) and secretaria decide. The school comes from the active profile, never from the form. */

export async function decideDependentAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = dependentsStaffActor(await requireActor("escola"));
  const result = await decideDependent(dependentDeps(), actor, formTexts(data, ["memberId", "decision", "reason"]));
  if (result.success) revalidatePath("/instituicao", "layout");
  return result;
}

export async function removeDependentAsStaffAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = dependentsStaffActor(await requireActor("escola"));
  const result = await removeDependentAsStaff(dependentDeps(), actor, formTexts(data, ["memberId", "reason"]));
  if (result.success) revalidatePath("/instituicao", "layout");
  return result;
}

export async function reactivateDependentAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = dependentsStaffActor(await requireActor("escola"));
  const result = await reactivateDependent(dependentDeps(), actor, formTexts(data, ["memberId"]));
  if (result.success) revalidatePath("/instituicao", "layout");
  return result;
}

export async function inviteDependentAccessAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = dependentsStaffActor(await requireActor("escola"));
  const result = await inviteDependentAccess(dependentDeps(), actor, formTexts(data, ["memberId", "email"]));
  if (result.success) revalidatePath("/instituicao", "layout");
  return result;
}

/** D160 — the coordination (RH) decides a request to free a locked slot. */
export async function decideSlotReleaseAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = slotDeciderActor(await requireActor("escola"));
  const result = await decideSlotRelease(slotRequestDeps(), actor, formTexts(data, ["requestId", "decision", "reason"]));
  if (result.success) revalidatePath("/instituicao", "layout");
  return result;
}

/** D160 — the coordination (RH) saves the rules of the slot release form for its own school. */
export async function saveSlotRulesAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = slotDeciderActor(await requireActor("escola"));
  const result = await saveSlotRules(slotRequestDeps(), actor, formTexts(data, ["enabled", "waitDays", "limitMonths"]));
  if (result.success) revalidatePath("/instituicao", "layout");
  return result;
}
