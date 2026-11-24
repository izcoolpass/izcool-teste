"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { eventResolveStore, resolveSecurityEvents } from "@/modules/security";
import { formText } from "@/shared/kernel/form-data";
import { isSuperAdmin } from "../_filters/viewer";

/** "Já olhamos isso" (D118): marks one event, or every open critical one, as checked, with a reason that is audited. */
export async function resolveSecurityEventsAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = await requireActor("admin");
  const result = await resolveSecurityEvents(
    eventResolveStore,
    { accountId: actor.accountId, requestIp: actor.requestIp ?? null, isSuperAdmin: isSuperAdmin(actor) },
    { scope: formText(data, "scope"), eventId: formText(data, "eventId"), reason: formText(data, "reason") },
  );
  if (result.success) {
    revalidatePath("/admin", "layout");
    return { success: true, data: { resolved: result.data.resolved } };
  }
  return result;
}
