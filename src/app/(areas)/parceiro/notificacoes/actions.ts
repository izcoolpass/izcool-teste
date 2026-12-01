"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { markNotificationsRead, notificationDeps, pushSubscriptionDeps, removePushSubscription, savePushSubscription, viewerOf } from "@/modules/notifications";
import { formTexts } from "@/shared/kernel/form-data";

/** D155 — the staff inbox of this area: the same use cases as the member's, on the signed-in account (field `id` marks one notice, none marks all). */
export async function markNotificationsReadAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await markNotificationsRead(notificationDeps(), viewerOf(await requireActor("parceiro")), formTexts(data, ["id"]));
  if (result.success) revalidatePath("/parceiro", "layout");
  return result;
}

export async function savePushSubscriptionAction(_: FormState, data: FormData): Promise<FormState> {
  return savePushSubscription(pushSubscriptionDeps(), viewerOf(await requireActor("parceiro")), formTexts(data, ["endpoint", "p256dh", "auth", "userAgent"]));
}

export async function removePushSubscriptionAction(_: FormState, data: FormData): Promise<FormState> {
  return removePushSubscription(pushSubscriptionDeps(), viewerOf(await requireActor("parceiro")), formTexts(data, ["endpoint"]));
}
