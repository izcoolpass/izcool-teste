"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { dependentDeps, holderActor, removeOwnDependent, requestDependent, requestSlotRelease, slotRequestDeps } from "@/modules/dependents";
import { formTexts } from "@/shared/kernel/form-data";

/** D144 — the holder's own actions. The card and the school come from the active profile; the form carries no ids of the holder. */

export async function requestDependentAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = holderActor(await requireActor("membro"));
  const result = await requestDependent(dependentDeps(), actor, formTexts(data, ["fullName", "cpf", "birthDate", "relationship", "relationshipNote", "email"]));
  if (result.success) revalidatePath("/carteirinha/dependentes");
  return result;
}

export async function removeOwnDependentAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = holderActor(await requireActor("membro"));
  const result = await removeOwnDependent(dependentDeps(), actor, formTexts(data, ["memberId", "reason"]));
  if (result.success) revalidatePath("/carteirinha", "layout");
  return result;
}

/** D160 — the holder asks the institution to free a slot locked by a removal. */
export async function requestSlotReleaseAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = holderActor(await requireActor("membro"));
  const result = await requestSlotRelease(slotRequestDeps(), actor, formTexts(data, ["slotIndex", "reason"]));
  if (result.success) revalidatePath("/carteirinha/dependentes");
  return result;
}
