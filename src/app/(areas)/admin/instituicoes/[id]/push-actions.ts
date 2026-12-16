"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { platformNoticeDeps, saveSchoolPushCap, viewerOf } from "@/modules/notifications";
import { formText } from "@/shared/kernel/form-data";

/** D155 — super admin only. Fields: schoolId (hidden), cap (0 to 7), locked (checkbox: the school stops editing its cap). */
export async function saveSchoolPushCapAction(_: FormState, data: FormData): Promise<FormState> {
  const schoolId = formText(data, "schoolId");
  const result = await saveSchoolPushCap(platformNoticeDeps(), viewerOf(await requireActor("admin")), {
    schoolId, cap: formText(data, "cap"), locked: data.has("locked") ? formText(data, "locked") || "on" : "",
  });
  if (result.success) revalidatePath(`/admin/instituicoes/${schoolId}`);
  return result;
}
