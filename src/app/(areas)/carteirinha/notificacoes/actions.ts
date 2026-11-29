"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { markNotificationsRead, notificationDeps, viewerOf } from "@/modules/notifications";
import { formTexts } from "@/shared/kernel/form-data";

/** D145 — mark one notice (input `id`) or all as read. Notices belong to the signed-in account, not to the active profile. */
export async function markNotificationsReadAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await markNotificationsRead(notificationDeps(), viewerOf(await requireActor("membro")), formTexts(data, ["id"]));
  if (result.success) revalidatePath("/carteirinha", "layout");
  return result;
}
