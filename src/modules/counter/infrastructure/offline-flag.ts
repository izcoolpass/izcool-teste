import "server-only";
import { sql } from "drizzle-orm";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { OfflineFlagStore } from "../application/offline-admin";

/** The flag for the admin page (RLS: a super admin sees every store). null = no such store. */
export async function offlineCounterEnabled(viewer: SessionIdentity, partnerId: string): Promise<boolean | null> {
  const [row] = await withUserTransaction(viewer, (tx) => tx.execute<{ enabled: boolean }>(sql`select offline_counter_enabled as enabled from app.partners where id = ${partnerId}`));
  return row?.enabled ?? null;
}

export function offlineFlagStore(viewer: SessionIdentity): OfflineFlagStore {
  return {
    async set(partnerId, enabled) {
      try {
        await withUserTransaction(viewer, (tx) => tx.execute(sql`select app.set_partner_offline_counter(${partnerId}::uuid, ${enabled})`));
        return "ok";
      } catch (error) {
        // The function raises 42501 for a non super admin and 22023 for an unknown store; anything else is a real failure.
        const code = ((error as { cause?: unknown })?.cause ?? error) as { code?: string };
        if (code.code === "42501") return "forbidden";
        if (code.code === "22023") return "not_found";
        throw error;
      }
    },
  };
}
