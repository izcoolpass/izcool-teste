"use server";

import { revalidatePath } from "next/cache";
import { answerNps, feedbackDeps, feedbackViewer } from "@/modules/feedback";
import { requireActor, type FormState } from "@/modules/identity";
import { formTexts } from "@/shared/kernel/form-data";

/** D152 — the member's answer (inputs `notificationId` and `score`) to "Você indicaria <loja>?". The notice belongs to the signed-in account, not to the active profile. */
export async function answerNpsAction(_: FormState, data: FormData): Promise<FormState> {
  const result = await answerNps(feedbackDeps(), feedbackViewer(await requireActor("membro")), formTexts(data, ["notificationId", "score"]));
  if (result.success) revalidatePath("/carteirinha", "layout");
  return result;
}
