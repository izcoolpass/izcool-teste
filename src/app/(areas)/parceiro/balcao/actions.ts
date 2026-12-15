"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { cancelUse, confirmUse, counterActor, counterDeps, endShift, lookupMember, markOffersSeen, startShift } from "@/modules/counter";
import { formText } from "@/shared/kernel/form-data";
import type { Result } from "@/shared/kernel/result";

/** Counter actions. The store comes from the active profile and the attendant from the shift cookie; hidden fields are only ids. */

const actor = async () => counterActor(await requireActor("parceiro"));

/** A shift that ended mid-action sends the screen back to the PIN pad. */
function refreshIfEnded<T>(result: Result<T>): Result<T> {
  if (!result.success && result.error.code === "UNAUTHENTICATED") revalidatePath("/parceiro/balcao", "layout");
  return result;
}

export async function startShiftAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await startShift(counterDeps(), await actor(), { pin: formText(data, "pin") });
  if (result.success) revalidatePath("/parceiro/balcao", "layout");
  return result;
}

export async function endShiftAction(): Promise<FormState> {
  await requireActor("parceiro");
  const result = await endShift(counterDeps());
  revalidatePath("/parceiro/balcao", "layout");
  return result;
}

export async function lookupAction(_: FormState, data: FormData): Promise<FormState> {
  return refreshIfEnded(await lookupMember(counterDeps(), await actor(), { input: formText(data, "input") }));
}

const CONFIRM_FIELDS = ["memberId", "benefitId", "method", "photoChecked", "purchase", "courtesy"] as const;

export async function confirmAction(_: FormState, data: FormData): Promise<FormState> {
  const raw = Object.fromEntries(CONFIRM_FIELDS.map((f) => [f, formText(data, f)]));
  return refreshIfEnded(await confirmUse(counterDeps(), await actor(), raw));
}

export async function cancelAction(_: FormState, data: FormData): Promise<FormState> {
  const result = refreshIfEnded(await cancelUse(counterDeps(), await actor(), { redemptionId: formText(data, "redemptionId"), reason: formText(data, "reason") }));
  if (result.success) revalidatePath("/parceiro/balcao/registros");
  return result;
}

/** D166 — the attendant opened Parcerias: their mark in the menu goes away. */
export async function markOffersSeenAction(): Promise<FormState> {
  const result = await markOffersSeen(counterDeps(), await actor());
  if (result.success) revalidatePath("/parceiro/balcao", "layout");
  return result;
}
