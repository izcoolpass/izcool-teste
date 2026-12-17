import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { InvitationScope } from "../domain/role-invitation";

/** What each invitable scope needs: the table to lock, the role and column, the audit prefix. Closed set: never user input. */
export const ROLE_SCOPE = {
  network: { table: sql`app.networks`, column: sql`network_id`, role: "network_admin", prefix: "network.admin" },
  school: { table: sql`app.schools`, column: sql`school_id`, role: "school_admin", prefix: "school.admin" },
  partner: { table: sql`app.partners`, column: sql`partner_id`, role: "partner_owner", prefix: "partner.owner" },
} as const satisfies Record<InvitationScope, unknown>;

/** Locks the scope row: concurrent changes to one scope's people are serialized (the first lock, before any invitation row). */
export async function lockScope(tx: SqlExecutor, scope: InvitationScope, scopeId: string): Promise<boolean> {
  const rows = await tx.execute(sql`select 1 from ${ROLE_SCOPE[scope].table} where id = ${scopeId}::uuid for update`);
  return rows.length > 0;
}

/** The role in this scope for the account: a revoked row comes back to life (the unique scope index covers revoked rows too), else a new row. */
export async function grantRoleSql(tx: SqlExecutor, scope: InvitationScope, scopeId: string, accountId: string, grantedBy: string | null): Promise<void> {
  const s = ROLE_SCOPE[scope];
  const revived = await tx.execute(sql`update app.role_assignments set status = 'active', granted_by = ${grantedBy}::uuid
    where account_id = ${accountId}::uuid and role = ${s.role}::app.app_role and ${s.column} = ${scopeId}::uuid returning id`);
  if (revived.length === 0) {
    await tx.execute(sql`insert into app.role_assignments (account_id, role, ${s.column}, granted_by) values (${accountId}::uuid, ${s.role}::app.app_role, ${scopeId}::uuid, ${grantedBy}::uuid)`);
  }
}
