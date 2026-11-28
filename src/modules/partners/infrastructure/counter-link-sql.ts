import { sql } from "drizzle-orm";
import { DEVICE_TTL_DAYS } from "@/shared/domain/counter-access";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { CounterLinkView, StaffDeviceView } from "../application/read-models";

/**
 * D139 — the owner's writes on the counter link, as the OWNER's own session: RLS lets only the owner of
 * the store read or revoke its links, devices and enrolments; column grants keep the digests out of
 * reach. Each function runs inside the caller's transaction and writes its audit row there. Neither the
 * personal code nor its digest ever reaches the audit.
 */

const audit = (tx: SqlExecutor, action: string, entity: string, entityId: string, partnerId: string, after: object | null) =>
  tx.execute(sql`select app.write_audit(${action}, ${entity}, ${entityId}::uuid, null, ${partnerId}::uuid, null, ${after === null ? null : JSON.stringify(after)}::text::jsonb, null)`);

export async function createLinkSql(tx: SqlExecutor, partnerId: string, accountId: string, code: string): Promise<{ id: string } | "exists"> {
  const active = await tx.execute(sql`select 1 from app.counter_links where partner_id = ${partnerId} and revoked_at is null`);
  if (active.length > 0) return "exists";
  const [row] = await tx.execute<{ id: string }>(sql`
    insert into app.counter_links (partner_id, code, created_by) values (${partnerId}, ${code}, ${accountId}) returning id`);
  if (!row) throw new Error("link insert returned no row");
  await audit(tx, "counter_link.created", "counter_link", row.id, partnerId, null);
  return row;
}

/** Revokes the active link and every device on it, and opens the new one: ONE transaction, so there is never a moment without a link or with two. */
export async function rotateLinkSql(tx: SqlExecutor, partnerId: string, accountId: string, code: string): Promise<{ id: string } | "no_link"> {
  const [old] = await tx.execute<{ id: string }>(sql`
    update app.counter_links set revoked_at = now() where partner_id = ${partnerId} and revoked_at is null returning id`);
  if (!old) return "no_link";
  const devices = await tx.execute(sql`update app.counter_devices set revoked_at = now() where link_id = ${old.id} and partner_id = ${partnerId} and revoked_at is null returning id`);
  const [row] = await tx.execute<{ id: string }>(sql`
    insert into app.counter_links (partner_id, code, created_by) values (${partnerId}, ${code}, ${accountId}) returning id`);
  if (!row) throw new Error("link insert returned no row");
  await audit(tx, "counter_link.rotated", "counter_link", row.id, partnerId, { previous_link: old.id, devices_revoked: devices.length });
  return row;
}

/** Sets the personal code and switches off every device of that attendant (the old code is gone, so are the places it opened). */
export async function setAccessCodeSql(tx: SqlExecutor, partnerId: string, staffId: string, digest: string): Promise<"ok" | "not_found"> {
  const updated = await tx.execute(sql`
    update app.partner_staff set access_code_digest = ${digest}, access_code_set_at = now() where id = ${staffId} and partner_id = ${partnerId} returning id`);
  if (updated.length === 0) return "not_found";
  const revoked = await tx.execute(sql`
    update app.counter_device_staff set revoked_at = now() where staff_id = ${staffId} and partner_id = ${partnerId} and revoked_at is null returning device_id`);
  await audit(tx, "staff.access_code_set", "partner_staff", staffId, partnerId, { devices_revoked: revoked.length });
  return "ok";
}

/** Switches ONE device off for ONE attendant (the other attendants released on it keep working). */
export async function revokeDeviceSql(tx: SqlExecutor, partnerId: string, staffId: string, deviceId: string): Promise<"ok" | "not_found"> {
  const updated = await tx.execute(sql`
    update app.counter_device_staff set revoked_at = now()
     where device_id = ${deviceId} and staff_id = ${staffId} and partner_id = ${partnerId} and revoked_at is null returning device_id`);
  if (updated.length === 0) return "not_found";
  await audit(tx, "counter_device.staff_revoked", "counter_device", deviceId, partnerId, { staff_id: staffId });
  return "ok";
}

// ---------------------------------------------------------------------------------------------
// Reads (the owner's session; RLS scopes everything to the own store)
// ---------------------------------------------------------------------------------------------

export async function activeLinkSql(tx: SqlExecutor, partnerId: string): Promise<CounterLinkView | null> {
  const [row] = await tx.execute<{ id: string; code: string; created_at: string }>(sql`
    select id, code, created_at::text as created_at from app.counter_links where partner_id = ${partnerId} and revoked_at is null`);
  return row ? { id: row.id, code: row.code, createdAt: row.created_at } : null;
}

const TTL = sql.raw(`interval '${DEVICE_TTL_DAYS} days'`);

/** The devices still valid, one row per attendant and device: released-at and last use. */
export async function staffDevicesSql(tx: SqlExecutor, partnerId: string): Promise<StaffDeviceView[]> {
  const rows = await tx.execute<{ staff_id: string; device_id: string; label: string | null; enrolled_at: string; last_used_at: string }>(sql`
    select e.staff_id, d.id as device_id, d.label, e.enrolled_at::text as enrolled_at, d.last_used_at::text as last_used_at
      from app.counter_device_staff e join app.counter_devices d on d.id = e.device_id and d.partner_id = e.partner_id
      join app.counter_links l on l.id = d.link_id and l.partner_id = d.partner_id and l.revoked_at is null
     where e.partner_id = ${partnerId} and e.revoked_at is null and d.revoked_at is null and d.last_used_at > now() - ${TTL}
     order by d.last_used_at desc`);
  return rows.map((r) => ({ staffId: r.staff_id, deviceId: r.device_id, label: r.label, enrolledAt: r.enrolled_at, lastUsedAt: r.last_used_at }));
}
