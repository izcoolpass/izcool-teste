"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { noticeActor, notificationDeps, previewSchoolNoticeAudience, sendSchoolNotice } from "@/modules/notifications";
import { formTexts } from "@/shared/kernel/form-data";

/** D145 — only the coordination (RH, `school_admin`) writes. The school comes from the active profile, never from the form. */

export async function previewSchoolNoticeAction(_: FormState, data: FormData): Promise<FormState> {
  return previewSchoolNoticeAudience(notificationDeps(), noticeActor(await requireActor("escola")), formTexts(data, ["title", "body", "audience"]));
}

export async function sendSchoolNoticeAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await sendSchoolNotice(notificationDeps(), noticeActor(await requireActor("escola")), formTexts(data, ["title", "body", "audience", "push"]));
  if (result.success) revalidatePath("/instituicao/avisos");
  return result;
}
