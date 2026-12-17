import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { AdminAccount } from "../application/network-ports";
import type { ManagerScope } from "../domain/manager";
import { ensureAdminAccount } from "./network-admin-sql";
import { grantRoleSql } from "./role-grant-sql";
import { inviteToRoleSql, viaInvitation } from "./role-invitation-sql";

/** What each scope needs: the table to lock, the role it grants, its column and its audit action. */
const SCOPE = {
  school: { table: sql`app.schools`, column: sql`school_id`, role: "school_admin", action: "school.admin_add" },
  partner: { table: sql`app.partners`, column: sql`partner_id`, role: "partner_owner", action: "partner.owner_add" },
} as const;

/** D165 inside the caller's transaction: account when new, role (re-activated when revoked before), invite and audit. The scope row is locked, as in a closure (D163). */
export async function addManagerSql(tx: SqlExecutor, scope: ManagerScope, scopeId: string, who: { name: string; email: string }, admin: AdminAccount, actorAccountId: string): Promise<"ok" | "not_found" | "already_admin" | "already_invited"> {
  const s = SCOPE[scope];
  const locked = await tx.execute(sql`select 1 from ${s.table} where id = ${scopeId}::uuid for update`);
  if (locked.length === 0) return "not_found";
  const [existing] = await tx.execute<{ id: string; status: string }>(sql`
    select id, status::text as status from app.role_assignments where account_id = ${admin.accountId}::uuid and role = ${s.role}::app.app_role and ${s.column} = ${scopeId}::uuid`);
  if (existing?.status === "active") return "already_admin";
  // D175: an existing active account is invited and holds the role only after accepting.
  if (viaInvitation(admin)) {
    const invited = await inviteToRoleSql(tx, scope, scopeId, admin.accountId, actorAccountId);
    return invited === "already_invited" ? invited : "ok";
  }
  await ensureAdminAccount(tx, admin, who, null);
  await grantRoleSql(tx, scope, scopeId, admin.accountId, actorAccountId);
  await tx.execute(sql`select app.write_audit(${s.action}, ${scope}, ${scopeId}::uuid, ${scope === "school" ? scopeId : null}::uuid, ${scope === "partner" ? scopeId : null}::uuid, null,
    ${JSON.stringify({ accountId: admin.accountId })}::text::jsonb, null)`);
  return "ok";
}

export interface StoreOwnerRow {
  accountId: string;
  fullName: string;
  email: string;
  accountStatus: "invited" | "active" | "suspended";
}

/** D165 — the people in charge of one store, for the super admin's page. */
export async function storeOwnersSql(tx: SqlExecutor, partnerId: string): Promise<StoreOwnerRow[]> {
  return tx.execute<StoreOwnerRow & Record<string, unknown>>(sql`
    select a.id as "accountId", a.full_name as "fullName", a.email::text as email, a.status::text as "accountStatus"
      from app.role_assignments ra join app.accounts a on a.id = ra.account_id
     where ra.partner_id = ${partnerId}::uuid and ra.role = 'partner_owner' and ra.status = 'active'
     order by a.full_name`);
}
