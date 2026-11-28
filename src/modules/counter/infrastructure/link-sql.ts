import { sql } from "drizzle-orm";
import { DEVICE_TTL_DAYS } from "@/shared/domain/counter-access";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { Attendant, EnrollInput, LinkContext } from "../application/ports";

/**
 * D139 — the counter link's statements on the privileged connection with NO actor: the person at the
 * counter has no session. Every statement re-checks the link, the store and the attendant in SQL.
 */

/** Days a released device stays valid after its last use (D139). */
export const DEVICE_TTL = sql.raw(`interval '${DEVICE_TTL_DAYS} days'`);

/** An ACTIVE link of an ACTIVE store: unknown, rotated and paused answer the same (null). */
export async function linkByCodeSql(tx: SqlExecutor, code: string): Promise<LinkContext | null> {
  const [row] = await tx.execute<{ id: string; partner_id: string; trade_name: string }>(sql`
    select l.id, l.partner_id, p.trade_name from app.counter_links l join app.partners p on p.id = l.partner_id
     where l.code = ${code} and l.revoked_at is null and p.status = 'active'`);
  return row ? { linkId: row.id, partnerId: row.partner_id, storeName: row.trade_name, code } : null;
}

export async function deviceByTokenDigestSql(tx: SqlExecutor, linkId: string, tokenDigest: string): Promise<{ id: string; enrolled: boolean } | null> {
  const [row] = await tx.execute<{ id: string; enrolled: boolean }>(sql`
    select d.id, exists (select 1 from app.counter_device_staff e join app.partner_staff ps on ps.id = e.staff_id and ps.partner_id = e.partner_id
                          where e.device_id = d.id and e.revoked_at is null and ps.status = 'active') as enrolled
      from app.counter_devices d
     where d.token_digest = ${tokenDigest} and d.link_id = ${linkId} and d.revoked_at is null and d.last_used_at > now() - ${DEVICE_TTL}`);
  return row ?? null;
}

export async function staffByAccessCodeSql(tx: SqlExecutor, partnerId: string, digest: string): Promise<Attendant | null> {
  const [row] = await tx.execute<{ id: string; name: string; location_id: string | null }>(sql`
    select ps.id, ps.display_name::text as name, ps.location_id from app.partner_staff ps join app.partners p on p.id = ps.partner_id
     where ps.partner_id = ${partnerId} and ps.access_code_digest = ${digest} and ps.status = 'active' and p.status = 'active'
     for share of ps`);
  return row ? { id: row.id, name: row.name, locationId: row.location_id } : null;
}

type Rows = Omit<EnrollInput, "digest"> & { staffId: string };

/** Locks the link (and its active store) for the length of the transaction; false when it is gone. */
async function lockLink(tx: SqlExecutor, input: { link: LinkContext }): Promise<boolean> {
  const [live] = await tx.execute(sql`
    select l.id from app.counter_links l join app.partners p on p.id = l.partner_id
     where l.id = ${input.link.linkId} and l.partner_id = ${input.link.partnerId} and l.revoked_at is null and p.status = 'active' for share of l`);
  return Boolean(live);
}

/**
 * Releases the device for the attendant holding the code, in the caller's transaction. The link and the store are
 * locked and re-checked (a rotation or a pause that committed first wins: "gone"); the attendant row is locked
 * `for share` and matched on the digest and status HERE, so a code regenerated or an attendant suspended before
 * this commit cannot enrol ("wrong_code"). A device that stopped being valid between the cookie read and now is
 * replaced by a new one instead of being revived.
 */
export async function enrollSql(tx: SqlExecutor, input: EnrollInput): Promise<{ attendant: Attendant; deviceId: string; created: boolean } | "wrong_code" | "gone"> {
  if (!(await lockLink(tx, input))) return "gone";
  const attendant = await staffByAccessCodeSql(tx, input.link.partnerId, input.digest);
  if (!attendant) return "wrong_code";
  return { attendant, ...(await enrollRows(tx, { ...input, staffId: attendant.id })) };
}

async function enrollRows(tx: SqlExecutor, input: Rows): Promise<{ deviceId: string; created: boolean }> {
  let deviceId: string | null = null;
  if (input.deviceId) {
    const [reused] = await tx.execute<{ id: string }>(sql`
      update app.counter_devices set last_used_at = now()
       where id = ${input.deviceId} and link_id = ${input.link.linkId} and partner_id = ${input.link.partnerId} and revoked_at is null and last_used_at > now() - ${DEVICE_TTL}
      returning id`);
    deviceId = reused?.id ?? null;
  }
  const created = deviceId === null;
  if (created) {
    const [row] = await tx.execute<{ id: string }>(sql`
      insert into app.counter_devices (partner_id, link_id, token_digest, label) values (${input.link.partnerId}, ${input.link.linkId}, ${input.newTokenDigest}, ${input.label})
      returning id`);
    if (!row) throw new Error("device insert returned no row");
    deviceId = row.id;
  }
  await tx.execute(sql`
    insert into app.counter_device_staff (device_id, staff_id, partner_id) values (${deviceId}, ${input.staffId}, ${input.link.partnerId})
    on conflict (device_id, staff_id) do update set revoked_at = null, enrolled_at = case when app.counter_device_staff.revoked_at is null then app.counter_device_staff.enrolled_at else now() end`);
  await tx.execute(sql`update app.partner_staff set last_used_at = now() where id = ${input.staffId}`);
  // The personal code, the token and the digests never reach the audit: who, where and on what device.
  await tx.execute(sql`select app.write_audit('counter_device.enrolled', 'counter_device', ${deviceId}::uuid, null, ${input.link.partnerId}::uuid, null,
    ${JSON.stringify({ staff_id: input.staffId, label: input.label, new_device: created })}::text::jsonb, null)`);
  return { deviceId: deviceId as string, created };
}
