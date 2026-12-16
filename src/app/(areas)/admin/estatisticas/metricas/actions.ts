"use server";

import { revalidatePath } from "next/cache";
import { requireActor, type FormState } from "@/modules/identity";
import { metricsStore, saveRoleVisibility, statisticsActor } from "@/modules/statistics";
import { formText } from "@/shared/kernel/form-data";

/** D174 — super admin only; checked again inside the transaction. Fields: role, visible (repeated ids). */
export async function saveMetricVisibilityAction(_: FormState, data: FormData): Promise<FormState> {
  const actor = statisticsActor(await requireActor("admin"));
  const result = await saveRoleVisibility(metricsStore, actor, { role: formText(data, "role"), visible: data.getAll("visible").filter((v): v is string => typeof v === "string") });
  if (result.success) revalidatePath("/admin/estatisticas/metricas");
  return result;
}
