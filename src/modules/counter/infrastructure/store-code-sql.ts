import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";

/**
 * D159 — the store's activation code, on the privileged connection with NO actor (the table has no grant at
 * all). The owner role is re-checked here, inside the caller's transaction, like the owner's cancel (D147).
 */

async function isOwner(tx: SqlExecutor, ownerAccountId: string, partnerId: string): Promise<boolean> {
  const [row] = await tx.execute(sql`
    select 1 from app.role_assignments ra join app.accounts a on a.id = ra.account_id and a.status = 'active'
     where ra.account_id = ${ownerAccountId} and ra.role = 'partner_owner' and ra.partner_id = ${partnerId} and ra.status = 'active'`);
  return Boolean(row);
}

/**
 * Replaces the code and signs out EVERY device of the store. The upsert locks the code row, so an enrolment that
 * matched the old code (`for share`) finishes first and its device is revoked here too; one that comes after sees
 * the new digest only.
 */
export async function setStoreCodeSql(tx: SqlExecutor, ownerAccountId: string, partnerId: string, digest: string): Promise<{ devicesRevoked: number } | "not_found"> {
  if (!(await isOwner(tx, ownerAccountId, partnerId))) return "not_found";
  const [row] = await tx.execute<{ first: boolean }>(sql`
    insert into app.counter_store_codes as c (partner_id, code_digest, set_by) values (${partnerId}, ${digest}, ${ownerAccountId})
    on conflict (partner_id) do update set code_digest = excluded.code_digest, set_by = excluded.set_by, set_at = now()
    returning (xmax = 0) as first`);
  const revoked = await tx.execute(sql`update app.counter_devices set revoked_at = now() where partner_id = ${partnerId} and revoked_at is null returning id`);
  // Neither the code nor its digest reaches the audit.
  await tx.execute(sql`select app.write_audit('counter_store_code.set', 'partner', ${partnerId}::uuid, null, ${partnerId}::uuid, null,
    ${JSON.stringify({ first: row?.first === true, devices_revoked: revoked.length, by: ownerAccountId })}::text::jsonb, null)`);
  return { devicesRevoked: revoked.length };
}

export async function storeCodeStatusSql(tx: SqlExecutor, ownerAccountId: string, partnerId: string): Promise<{ setAt: string | null } | "not_found"> {
  if (!(await isOwner(tx, ownerAccountId, partnerId))) return "not_found";
  const [row] = await tx.execute<{ set_at: string }>(sql`select set_at::text as set_at from app.counter_store_codes where partner_id = ${partnerId}`);
  return { setAt: row?.set_at ?? null };
}
