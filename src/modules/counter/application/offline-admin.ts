import { z } from "zod";
import { fail, failFromZod, ok, type Result } from "@/shared/kernel/result";

export interface OfflineFlagStore {
  /** Calls `app.set_partner_offline_counter` as the admin's session: the database re-checks super admin and audits. */
  set(partnerId: string, enabled: boolean): Promise<"ok" | "forbidden" | "not_found">;
}

const input = z.object({ partnerId: z.uuid(), enabled: z.boolean() });

/** D156 — only the super admin turns a store's offline counter on or off. */
export async function setOfflineCounter(store: OfflineFlagStore, actor: { isSuperAdmin: boolean }, raw: { partnerId: string; enabled: boolean }): Promise<Result<{ enabled: boolean }>> {
  if (!actor.isSuperAdmin) return fail("FORBIDDEN");
  const parsed = input.safeParse(raw);
  if (!parsed.success) return failFromZod(parsed.error);
  const outcome = await store.set(parsed.data.partnerId, parsed.data.enabled);
  if (outcome === "forbidden") return fail("FORBIDDEN");
  if (outcome === "not_found") return fail("NOT_FOUND");
  return ok({ enabled: parsed.data.enabled });
}
