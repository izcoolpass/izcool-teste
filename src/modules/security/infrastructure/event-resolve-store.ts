import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { ResolveStore } from "../application/resolve-events";

/**
 * Runs as the super admin's own session: the update policy (super admin only) and the column grant
 * (`resolved_at`, `resolved_by`) stand under the use case. Nothing but those two columns can change.
 */
export const eventResolveStore: ResolveStore = {
  async resolve(actor, scope, reason) {
    return withUserTransaction({ accountId: actor.accountId, requestIp: actor.requestIp ?? undefined }, async (tx) => {
      const exec = executorOf(tx);
      const rows =
        scope.kind === "one"
          ? await exec.execute<{ id: string }>(sql`
              update app.security_events set resolved_at = now(), resolved_by = ${actor.accountId}::uuid
               where id = ${scope.eventId}::uuid and resolved_at is null returning id`)
          : await exec.execute<{ id: string }>(sql`
              update app.security_events set resolved_at = now(), resolved_by = ${actor.accountId}::uuid
               where severity = 'critical' and resolved_at is null and last_seen_at > now() - interval '24 hours' returning id`);
      if (rows.length === 0) return 0;
      // One audit row per use: the event itself for one, the count for the batch. No personal data, only ids and the count.
      const after = JSON.stringify(scope.kind === "one" ? { severity_scope: "one", resolved_ids: [rows[0]!.id] } : { severity_scope: "critical", window: "24h", resolved: rows.length, resolved_ids: rows.map((r) => r.id) });
      await exec.execute(sql`
        select app.write_audit('security_event.resolved', 'security_event', ${scope.kind === "one" ? rows[0]!.id : null}::uuid, null, null, null,
          ${after}::text::jsonb, ${reason})`);
      return rows.length;
    });
  },
};
