"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { markNotificationsRead, notificationDeps, pushSubscriptionDeps, removePushSubscription, savePushSubscription, viewerOf } from "@/modules/notifications";
import { formTexts } from "@/shared/kernel/form-data";

/** D145 — mark one notice (input `id`) or all as read. Notices belong to the signed-in account, not to the active profile. */
export async function markNotificationsReadAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await markNotificationsRead(notificationDeps(), viewerOf(await requireActor("membro")), formTexts(data, ["id"]));
  if (result.success) revalidatePath("/carteirinha", "layout");
  return result;
}

/** D150 — turn the phone alerts on for this device. The row belongs to the signed-in account; the use case validates the endpoint (only real push services) and the keys. */
export async function savePushSubscriptionAction(_: FormState, data: FormData): Promise<FormState> {
  return savePushSubscription(pushSubscriptionDeps(), viewerOf(await requireActor("membro")), formTexts(data, ["endpoint", "p256dh", "auth", "userAgent"]));
}

export async function removePushSubscriptionAction(_: FormState, data: FormData): Promise<FormState> {
  return removePushSubscription(pushSubscriptionDeps(), viewerOf(await requireActor("membro")), formTexts(data, ["endpoint"]));
}
