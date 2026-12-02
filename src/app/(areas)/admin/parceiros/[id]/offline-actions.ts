"use server";

import { revalidatePath } from "next/cache";
import { offlineFlagStore, setOfflineCounter } from "@/modules/counter";
import { requireActor } from "@/modules/identity";
import { tenancyActor } from "@/modules/tenancy";
import type { Result } from "@/shared/kernel/result";

/** D156 — the super admin turns the store's offline counter on or off (audited in SQL). */
export async function setOfflineCounterAction(partnerId: string, enabled: boolean): Promise<Result<{ enabled: boolean }>> {
  const actor = await requireActor("admin");
  const result = await setOfflineCounter(offlineFlagStore({ accountId: actor.accountId, requestIp: actor.requestIp ?? undefined }), tenancyActor(actor), { partnerId, enabled });
  if (result.success) revalidatePath(`/admin/parceiros/${partnerId}`);
  return result;
}
