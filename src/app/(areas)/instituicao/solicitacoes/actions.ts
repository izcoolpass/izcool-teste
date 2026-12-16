"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { decideGuardianRequest, guardianActor, guardianRequestDeps } from "@/modules/guardianship";
import { formText } from "@/shared/kernel/form-data";

/** D136 — the school approves or refuses a "sou responsável por…" request. The school comes from the active profile. */
export async function decideGuardianRequestAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = guardianActor(await requireActor("escola"));
  const result = await decideGuardianRequest(guardianRequestDeps(), actor, {
    requestId: formText(data, "requestId"),
    decision: formText(data, "decision"),
    reason: formText(data, "reason"),
  });
  if (result.success) revalidatePath("/instituicao", "layout");
  return result;
}
