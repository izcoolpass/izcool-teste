import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { EnableStore } from "../application/ports";

/**
 * Every statement runs as the super admin's own session: RLS (`school_settings_update`), the column grant
 * and the commercial-settings guard trigger stand under the use case. Same audit action as the support
 * edit, so the change shows in the institution's "Alterações" card.
 */
export const enableStore: EnableStore = {
  set: (schoolId, enabled, reason, actor) =>
    withUserTransaction({ accountId: actor.accountId, requestIp: actor.requestIp ?? undefined }, async (tx) => {
      const db = executorOf(tx);
      const [row] = await db.execute<{ enabled: boolean }>(sql`select dependents_enabled as enabled from app.school_settings where school_id = ${schoolId}::uuid for update`);
      if (!row) return "not_found";
      if (row.enabled === enabled) return "unchanged";
      await db.execute(sql`update app.school_settings set dependents_enabled = ${enabled} where school_id = ${schoolId}::uuid`);
      await db.execute(sql`select app.write_audit('support.school_update', 'school', ${schoolId}::uuid, ${schoolId}::uuid, null,
        ${JSON.stringify({ dependents_enabled: String(row.enabled) })}::text::jsonb, ${JSON.stringify({ dependents_enabled: String(enabled) })}::text::jsonb, ${reason})`);
      return "ok";
    }),
};
