import { sql } from "drizzle-orm";
import { DEVICE_TTL_DAYS } from "@/shared/domain/counter-access";
import { timeZoneForUf } from "@/shared/domain/time-zone";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { DeviceRowStatus, EnrollInput, LinkContext, LinkLookup } from "../application/ports";

/**
 * D139/D159 — the counter link's statements on the privileged connection with NO actor: the person at the
 * counter has no session. Every statement re-checks the link, the store and the store's code in SQL.
 */

/** Days a released device stays valid after its last use (D139). */
export const DEVICE_TTL = sql.raw(`interval '${DEVICE_TTL_DAYS} days'`);

/** The store's CURRENT link (unknown and rotated answer null); a paused or not-active store answers `active: false`. */
export async function linkByCodeSql(tx: SqlExecutor, code: string): Promise<LinkLookup | null> {
  const [row] = await tx.execute<{ id: string; partner_id: string; trade_name: string; status: string; uf: string | null }>(sql`
    select l.id, l.partner_id, p.trade_name, p.status::text as status,
           (select pl.state::text from app.partner_locations pl where pl.partner_id = p.id order by pl.is_primary desc, pl.created_at limit 1) as uf
      from app.counter_links l join app.partners p on p.id = l.partner_id
     where l.code = ${code} and l.revoked_at is null`);
  if (!row) return null;
  if (row.status !== "active") return { active: false, storeName: row.trade_name };
  return { active: true, link: { linkId: row.id, partnerId: row.partner_id, storeName: row.trade_name, code, timeZone: timeZoneForUf(row.uf) } };
}

/** D159 — the device of a cookie token of THIS link and why it can (or cannot) open shifts. Revoked wins over expired. */
export async function deviceByTokenDigestSql(tx: SqlExecutor, linkId: string, tokenDigest: string): Promise<{ id: string; status: DeviceRowStatus } | null> {
  const [row] = await tx.execute<{ id: string; status: DeviceRowStatus }>(sql`
    select d.id, case when d.revoked_at is not null then 'revoked'
                      when d.last_used_at <= now() - ${DEVICE_TTL} then 'expired'
                      when d.store_enrolled_at is null then 'not_enrolled'
                      else 'enrolled' end as status
      from app.counter_devices d
     where d.token_digest = ${tokenDigest} and d.link_id = ${linkId}`);
  return row ?? null;
}

/** D159 — the store's current activation code matches, locked `for share` so a regeneration waits for this enrolment (or wins before it). */
export async function storeCodeMatchesSql(tx: SqlExecutor, partnerId: string, digest: string): Promise<boolean> {
  const [row] = await tx.execute(sql`
    select 1 from app.counter_store_codes c join app.partners p on p.id = c.partner_id
     where c.partner_id = ${partnerId} and c.code_digest = ${digest} and p.status = 'active' for share of c`);
  return Boolean(row);
}

/** Locks the link (and its active store) for the length of the transaction; false when it is gone. */
async function lockLink(tx: SqlExecutor, input: { link: LinkContext }): Promise<boolean> {
  const [live] = await tx.execute(sql`
    select l.id from app.counter_links l join app.partners p on p.id = l.partner_id
     where l.id = ${input.link.linkId} and l.partner_id = ${input.link.partnerId} and l.revoked_at is null and p.status = 'active' for share of l`);
  return Boolean(live);
}

/**
 * D159 — releases the device FOR THE STORE with its activation code, in the caller's transaction. The link and the store
 * are locked and re-checked (a rotation or a pause that committed first wins: "gone"); the code row is matched and locked
 * HERE, so a code regenerated before this commit cannot enrol ("wrong_code"). A device that stopped being valid between
 * the cookie read and now is replaced by a new one instead of being revived.
 */
export async function enrollSql(tx: SqlExecutor, input: EnrollInput): Promise<{ deviceId: string; created: boolean } | "wrong_code" | "gone"> {
  if (!(await lockLink(tx, input))) return "gone";
  if (!(await storeCodeMatchesSql(tx, input.link.partnerId, input.digest))) return "wrong_code";
  return enrollRows(tx, input);
}

async function enrollRows(tx: SqlExecutor, input: EnrollInput): Promise<{ deviceId: string; created: boolean }> {
  let deviceId: string | null = null;
  if (input.deviceId) {
    const [reused] = await tx.execute<{ id: string }>(sql`
      update app.counter_devices set last_used_at = now(), store_enrolled_at = now()
       where id = ${input.deviceId} and link_id = ${input.link.linkId} and partner_id = ${input.link.partnerId} and revoked_at is null and last_used_at > now() - ${DEVICE_TTL}
      returning id`);
    deviceId = reused?.id ?? null;
  }
  const created = deviceId === null;
  if (created) {
    const [row] = await tx.execute<{ id: string }>(sql`
      insert into app.counter_devices (partner_id, link_id, token_digest, label, store_enrolled_at)
      values (${input.link.partnerId}, ${input.link.linkId}, ${input.newTokenDigest}, ${input.label}, now())
      returning id`);
    if (!row) throw new Error("device insert returned no row");
    deviceId = row.id;
  }
  // The code, the token and the digests never reach the audit: where and on what device.
  await tx.execute(sql`select app.write_audit('counter_device.enrolled', 'counter_device', ${deviceId}::uuid, null, ${input.link.partnerId}::uuid, null,
    ${JSON.stringify({ by: "store_code", label: input.label, new_device: created })}::text::jsonb, null)`);
  return { deviceId: deviceId as string, created };
}
