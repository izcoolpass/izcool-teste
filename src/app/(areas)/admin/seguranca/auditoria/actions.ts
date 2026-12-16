"use server";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/modules/identity";
import { requestAuditChainCheck } from "@/modules/security";
import { isSuperAdmin } from "../../_filters/viewer";

/** "Conferir agora": thin adapter. The viewer comes from the session; the cached result is dropped and the page re-renders with a fresh check. */
export async function checkAuditChainAction(): Promise<void> {
  const actor = await requireActor("admin");
  const result = requestAuditChainCheck({ accountId: actor.accountId, isSuperAdmin: isSuperAdmin(actor) });
  if (result.success) revalidatePath("/admin/seguranca/auditoria");
}
