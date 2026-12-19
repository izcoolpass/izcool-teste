"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { cancelPhotoDraft, memberSelf, membershipDeps, requestChange, submitPhoto, uploadPhoto } from "@/modules/membership";
import { formText } from "@/shared/kernel/form-data";
import { fail } from "@/shared/kernel/result";

/** Member actions. The card always comes from the active profile; the form carries no ids. */

export async function requestChangeAction(_: FormState, data: FormData): Promise<FormState> {
  const self = memberSelf(await requireActor("membro"));
  const result = await requestChange(membershipDeps(), self, { field: formText(data, "field"), value: formText(data, "value") });
  if (result.success) revalidatePath("/carteirinha/dados");
  return result;
}

/** US4.2 — the photo becomes a draft the member previews before confirming (D89). */
export async function uploadPhotoAction(_: FormState, data: FormData): Promise<FormState> {
  const self = memberSelf(await requireActor("membro"));
  const file = data.get("photo");
  if (!(file instanceof File) || file.size === 0) return fail("VALIDATION_FAILED", { message: "Escolha uma foto.", fields: { photo: ["Escolha uma foto."] } });
  const result = await uploadPhoto(membershipDeps(), self, new Uint8Array(await file.arrayBuffer()));
  if (result.success) revalidatePath("/carteirinha", "layout"); // the draft waits for confirmation: the tab is marked
  return result;
}

export async function submitPhotoAction(_: FormState, data: FormData): Promise<FormState> {
  const self = memberSelf(await requireActor("membro"));
  const result = await submitPhoto(membershipDeps(), self, { photoId: formText(data, "photoId") });
  if (result.success) revalidatePath("/carteirinha", "layout");
  return result;
}

/** D177 — "Cancelar": discards the member's own unsent preview; the approved and the pending photo stay. */
export async function cancelPhotoAction(): Promise<FormState> {
  const self = memberSelf(await requireActor("membro"));
  const result = await cancelPhotoDraft(membershipDeps(), self);
  if (result.success) revalidatePath("/carteirinha", "layout");
  return result;
}
