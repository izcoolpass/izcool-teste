import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { Attendant, CancelOutcome, ConfirmOutcome, ConfirmRequest, CounterDevice, LookupDigests, LookupOutcome, Method, RecentUse } from "../application/ports";
import type { CounterTarget } from "../domain/identifier";
import { DEVICE_TTL } from "./link-sql";
import { appliedDiscount } from "../domain/progressive";
import { computeSaving, maxPurchaseCents, purchaseMissing, type Saving } from "../domain/savings";
import { audienceFits, benefitVerdict, cardProblems, courtesyFor } from "../domain/verdict";
import { cardById, cardFactsOf, cardsByCode, cardsByCpf, lockedOffer, lookupCardOf, offerFactsOf, offersForCards } from "./counter-facts";

/**
 * The counter engine's statements, on the privileged connection with NO actor (`auth.uid()` is
 * null): the store's session cannot read members, and the guard trigger would treat an owner's id as
 * a session that may not touch `redemptions_count`. The attendant and the store are checked here in
 * SQL, inside the same transaction, and recorded on every row.
 */

export const MISS_LIMIT = 5;
export const MISS_WINDOW_SECONDS = 15 * 60;
export const HOURLY_LIMIT = 120;
// A store can register many attendants, each with a fresh budget: the store as a whole is capped too.
export const STORE_MISS_LIMIT = 20;
export const STORE_HOURLY_LIMIT = 600;


/**
 * D139/D159 — the device must be valid right now: not revoked, used in the last 30 days, on an ACTIVE link, and
 * released for the STORE with its activation code (any active attendant of the store then works on it). Joined to
 * the attendant query, so one statement answers all of it.
 */
const onDevice = (deviceId: string | null) =>
  deviceId === null
    ? sql``
    : sql`
      join app.counter_devices d on d.id = ${deviceId} and d.partner_id = ps.partner_id and d.revoked_at is null and d.store_enrolled_at is not null and d.last_used_at > now() - ${DEVICE_TTL}
      join app.counter_links l on l.id = d.link_id and l.partner_id = d.partner_id and l.revoked_at is null`;

/** The device's last use moves forward, at most once an hour: reads and actions never write on every request. */
async function touchDevice(tx: SqlExecutor, deviceId: string | null, force: boolean): Promise<void> {
  if (deviceId === null) return;
  await tx.execute(force
    ? sql`update app.counter_devices set last_used_at = now() where id = ${deviceId}`
    : sql`update app.counter_devices set last_used_at = now() where id = ${deviceId} and last_used_at < now() - interval '1 hour'`);
}

/** The attendant works only while their store is itself active: a paused or blocked store opens no shift and keeps none. */
export async function attendantByPinSql(tx: SqlExecutor, partnerId: string, pinDigest: string, deviceId: string | null = null): Promise<Attendant | null> {
  const [row] = await tx.execute<{ id: string; name: string; location_id: string | null }>(sql`
    select ps.id, ps.display_name::text as name, ps.location_id from app.partner_staff ps join app.partners p on p.id = ps.partner_id ${onDevice(deviceId)}
     where ps.partner_id = ${partnerId} and ps.pin_digest = ${pinDigest} and ps.status = 'active' and p.status = 'active' and (ps.locked_until is null or ps.locked_until <= now())`);
  if (!row) return null;
  await tx.execute(sql`update app.partner_staff set last_used_at = now() where id = ${row.id}`);
  await touchDevice(tx, deviceId, true);
  return { id: row.id, name: row.name, locationId: row.location_id };
}

export async function attendantSql(tx: SqlExecutor, partnerId: string, staffId: string, deviceId: string | null = null): Promise<Attendant | null> {
  const [row] = await tx.execute<{ id: string; name: string; location_id: string | null }>(sql`
    select ps.id, ps.display_name::text as name, ps.location_id from app.partner_staff ps join app.partners p on p.id = ps.partner_id ${onDevice(deviceId)}
     where ps.id = ${staffId} and ps.partner_id = ${partnerId} and ps.status = 'active' and p.status = 'active'`);
  if (!row) return null;
  await touchDevice(tx, deviceId, false);
  return { id: row.id, name: row.name, locationId: row.location_id };
}

export const ipOf = (ip: string | null) => sql`(case when ${ip}::text ~ '^[0-9a-fA-F:.]{3,45}$' then ${ip}::text::inet end)`;

/** Counts of the attempts log in the last hour, for one attendant (`staffId`) or the whole store (null). */
async function scanCounts(tx: SqlExecutor, partnerId: string, staffId: string | null) {
  const [row] = await tx.execute<{ misses: number; hourly: number; miss_retry: number | null; hour_retry: number | null }>(sql`
    select count(*) filter (where not found and created_at > now() - make_interval(secs => ${MISS_WINDOW_SECONDS}))::int as misses,
           count(*)::int as hourly,
           ceil(extract(epoch from (min(created_at) filter (where not found and created_at > now() - make_interval(secs => ${MISS_WINDOW_SECONDS})) + make_interval(secs => ${MISS_WINDOW_SECONDS}) - now())))::int as miss_retry,
           ceil(extract(epoch from (min(created_at) + interval '1 hour' - now())))::int as hour_retry
      from app.redemption_attempts where partner_id = ${partnerId} and (${staffId}::uuid is null or staff_id = ${staffId}::uuid) and created_at > now() - interval '1 hour'`);
  return row;
}

/** Anti-scan (D33, US8.2): too many misses or too many lookups, by attendant and by store, counted from the attempts log. */
export async function scanBlock(tx: SqlExecutor, partnerId: string, staffId: string): Promise<{ retryAfterSeconds: number; reason: "misses" | "hourly" } | null> {
  for (const [who, missLimit, hourlyLimit] of [[staffId, MISS_LIMIT, HOURLY_LIMIT], [null, STORE_MISS_LIMIT, STORE_HOURLY_LIMIT]] as const) {
    const row = await scanCounts(tx, partnerId, who);
    if (!row) continue;
    if (row.misses >= missLimit) return { reason: "misses", retryAfterSeconds: Math.max(1, row.miss_retry ?? MISS_WINDOW_SECONDS) };
    if (row.hourly >= hourlyLimit) return { reason: "hourly", retryAfterSeconds: Math.max(1, row.hour_retry ?? 3600) };
  }
  return null;
}

export async function lookupSql(tx: SqlExecutor, device: CounterDevice, attendant: Attendant, target: CounterTarget, digests: LookupDigests): Promise<LookupOutcome> {
  const blocked = await scanBlock(tx, device.partnerId, attendant.id);
  if (blocked) return { blocked };
  // Members are searched by THEIR digest; the attempts log keeps the other one, which joins to nothing.
  const found = target.kind === "cpf"
    ? digests.cpf === null ? [] : await cardsByCpf(tx, device.partnerId, digests.cpf)
    : await cardsByCode(tx, device.partnerId, target.code);
  await tx.execute(sql`insert into app.redemption_attempts (partner_id, staff_id, input_digest, method, found, ip)
    values (${device.partnerId}, ${attendant.id}, ${digests.input}, ${target.kind}::app.redemption_method, ${found.length > 0}, ${ipOf(device.requestIp)})`);
  const offers = await offersForCards(tx, device.partnerId, found);
  return { cards: found.map((card) => lookupCardOf(card, offers.get(card.id) ?? [])) };
}

export const money = (cents: number) => `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
export const centsOf = (value: string | null): number | null => (value === null ? null : Math.round(Number(value) * 100));

interface SavingBasis {
  mode: "estimated" | "real";
  avgTicketCents: number | null;
}

export async function savingBasis(tx: SqlExecutor, schoolId: string, partnerId: string): Promise<SavingBasis> {
  const [row] = await tx.execute<{ mode: "estimated" | "real"; avg_ticket: string | null }>(sql`
    select ss.value_capture_mode::text as mode, p.avg_ticket::text as avg_ticket from app.school_settings ss, app.partners p where ss.school_id = ${schoolId} and p.id = ${partnerId}`);
  return { mode: row?.mode ?? "estimated", avgTicketCents: centsOf(row?.avg_ticket ?? null) };
}

/**
 * A double tap or a retried request is the same use, not a second one: the same attendant, card and
 * offer within ten seconds answers with the first record. It runs right under the offer's lock and
 * BEFORE the quota, the courtesy and the verdict, which would all already count the first request.
 */
async function twinOf(tx: SqlExecutor, memberId: string, benefitId: string, staffId: string, basis: SavingBasis): Promise<Extract<ConfirmOutcome, { approved: true }> | null> {
  const [twin] = await tx.execute<{ id: string; saved: string; purchase: string | null; mode: "estimated" | "real"; courtesy: boolean }>(sql`
    select r.id, r.saved_amount::text as saved, r.purchase_amount::text as purchase, r.value_mode::text as mode, r.courtesy
      from app.redemptions r
     where r.member_id = ${memberId} and r.benefit_id = ${benefitId} and r.staff_id = ${staffId} and r.status = 'approved' and r.created_at > now() - interval '10 seconds'
     order by r.created_at desc limit 1`);
  if (!twin) return null;
  const saving: Saving = { savedCents: centsOf(twin.saved) ?? 0, baseCents: centsOf(twin.purchase) ?? basis.avgTicketCents, mode: twin.mode };
  return { approved: true, redemptionId: twin.id, saving, duplicate: true, courtesy: twin.courtesy };
}

/**
 * Whether the card already used its one courtesy. The member row is locked first, so two attendants
 * waiving at the same moment queue up: the second reads the first's grant and is refused cleanly
 * instead of hitting the primary key. `for no key update` leaves ordinary inserts (FK checks) alone.
 */
async function courtesyUsed(tx: SqlExecutor, memberId: string): Promise<boolean> {
  await tx.execute(sql`select 1 from app.members where id = ${memberId} for no key update`);
  const [row] = await tx.execute<{ used: boolean }>(sql`select exists (select 1 from app.courtesy_grants where member_id = ${memberId}) as used`);
  return row?.used === true;
}

/** The second step (US8.3/US8.4): lock the offer, repeat the verdict, record the use and count it. */
export async function confirmSql(tx: SqlExecutor, device: CounterDevice, attendant: Attendant, request: ConfirmRequest): Promise<ConfirmOutcome> {
  // Suspended since the shift began, or the store itself no longer active: the screen goes back to the PIN pad.
  if (!(await attendantSql(tx, device.partnerId, attendant.id, "deviceId" in device ? device.deviceId : null))) return { rejected: "no_shift" };
  const card = await cardById(tx, device.partnerId, request.memberId);
  if (!card) return { rejected: "benefit_not_found" };
  const offer = await lockedOffer(tx, device.partnerId, request.benefitId, card);
  if (!offer || offer.school_id !== card.school_id || !audienceFits(offer.audience, card.kind, card.holder_kind)) return { rejected: "benefit_not_found" };

  const basis = await savingBasis(tx, card.school_id, device.partnerId);
  const twin = await twinOf(tx, card.id, offer.id, attendant.id, basis);
  if (twin) return twin;

  const now = new Date(card.db_now);
  const problems = cardProblems(cardFactsOf(card));
  const waived = request.courtesy ? courtesyFor(problems) : null;
  // D183: without the photo check only a card with no approved photo goes on (it may have been approved since the lookup).
  if (card.photo_id && !request.photoChecked) return { rejected: "photo_unchecked" };
  if (waived && (await courtesyUsed(tx, card.id))) return { rejected: "courtesy_used" };
  if (problems.length > 0 && !waived) return { approved: false, reason: problems[0]!, nextAt: null, detail: null };
  const verdict = benefitVerdict(offerFactsOf(offer, card), now);
  if (!verdict.ok) return { approved: false, reason: verdict.reason, nextAt: verdict.nextAt?.toISOString() ?? null, detail: verdict.detail ?? null };

  if (purchaseMissing(basis.mode, request.purchaseCents)) return { rejected: "purchase_required" };
  if (request.purchaseCents !== null && request.purchaseCents > maxPurchaseCents(basis.avgTicketCents)) return { rejected: "purchase_too_high" };
  // D149: a progressive offer's bigger discount is decided here, from this card's earlier uses counted under the offer's lock.
  const applied = appliedDiscount({ offerType: offer.offer_type, discountValue: offer.discount_value, progressiveEvery: offer.progressive_every, progressiveDiscountValue: offer.progressive_discount_value }, offer.used_total);
  const saving = computeSaving({ discountType: offer.discount_type, discountValue: applied.value, purchaseCents: request.purchaseCents, avgTicketCents: basis.avgTicketCents });

  const [row] = await tx.execute<{ id: string }>(sql`
    insert into app.redemptions (school_id, partner_id, location_id, benefit_id, member_id, member_kind, member_code, staff_id, method, status,
                                 purchase_amount, discount_amount, saved_amount, value_mode, photo_confirmed, courtesy, courtesy_reason)
    values (${card.school_id}, ${device.partnerId}, ${attendant.locationId}, ${offer.id}, ${card.id}, ${card.kind}::app.member_kind, ${card.member_code}, ${attendant.id},
            ${request.method}::app.redemption_method, 'approved', ${request.purchaseCents === null ? null : money(request.purchaseCents)}::numeric,
            ${money(saving.savedCents)}::numeric, ${money(saving.savedCents)}::numeric, ${saving.mode}::app.value_mode, ${card.photo_id !== null}, ${waived !== null}, ${waived}::app.deny_reason)
    returning id`);
  if (!row) throw new Error("redemption insert returned no row");
  await tx.execute(sql`update app.benefits set redemptions_count = redemptions_count + 1 where id = ${offer.id}`);
  if (waived) await grantCourtesy(tx, card.school_id, row.id, waived, attendant, device.partnerId);
  return { approved: true, redemptionId: row.id, saving, duplicate: false, courtesy: waived !== null, offerType: offer.offer_type };
}

/** One courtesy per person, ever (US8.4): `courtesyUsed` queues simultaneous waivers and the primary key is the backstop; the school's coordination is told and the audit records it. */
async function grantCourtesy(tx: SqlExecutor, schoolId: string, redemptionId: string, reason: string, attendant: Attendant, partnerId: string) {
  // The partition key is copied inside SQL: a created_at read back through JS would lose its microseconds.
  await tx.execute(sql`insert into app.courtesy_grants (member_id, redemption_id, redemption_created_at)
    select r.member_id, r.id, r.created_at from app.redemptions r where r.id = ${redemptionId}`);
  const body = `Uma loja parceira concedeu a cortesia única a uma carteirinha ${reason === "foto_pendente" ? "sem foto aprovada" : "com pendência administrativa"}. Confira a situação.`;
  await tx.execute(sql`
    insert into app.notifications (account_id, school_id, kind, title, body, deep_link)
    select ra.account_id, ${schoolId}, 'courtesy_granted', 'Cortesia concedida no balcão',
           ${body}, '/instituicao'
      from app.role_assignments ra join app.accounts a on a.id = ra.account_id and a.status = 'active'
     where ra.school_id = ${schoolId} and ra.role = 'school_admin' and ra.status = 'active'`);
  await tx.execute(sql`select app.write_audit('redemption.courtesy', 'redemption', ${redemptionId}::uuid, ${schoolId}::uuid, ${partnerId}::uuid, null,
    ${JSON.stringify({ reason, staff_id: attendant.id })}::text::jsonb, null)`);
}

export function cancelSql(tx: SqlExecutor, device: CounterDevice, attendant: Attendant, redemptionId: string, reason: string): Promise<CancelOutcome> {
  return cancelUseSql(tx, device.partnerId, redemptionId, reason, { staffId: attendant.id });
}

/**
 * D147 — the store owner cancels any approved use of THEIR store within 24 h. The owner role is
 * re-checked here (the system connection bypasses RLS), and the partner id comes from the profile.
 */
export async function ownerCancelSql(tx: SqlExecutor, ownerAccountId: string, partnerId: string, redemptionId: string, reason: string): Promise<CancelOutcome> {
  const [owner] = await tx.execute(sql`
    select 1 from app.role_assignments ra join app.accounts a on a.id = ra.account_id and a.status = 'active'
     where ra.account_id = ${ownerAccountId} and ra.role = 'partner_owner' and ra.partner_id = ${partnerId} and ra.status = 'active'`);
  if (!owner) return "not_found";
  return cancelUseSql(tx, partnerId, redemptionId, reason, { ownerAccountId });
}

/** The attendant only cancels their own use; the owner cancels any. Quota, stock and courtesy come back (US8.5). */
async function cancelUseSql(tx: SqlExecutor, partnerId: string, redemptionId: string, reason: string, by: { staffId: string } | { ownerAccountId: string }): Promise<CancelOutcome> {
  const [row] = await tx.execute<{ status: string; staff_id: string; benefit_id: string | null; school_id: string; recent: boolean }>(sql`
    select status::text as status, staff_id, benefit_id, school_id, (created_at > now() - interval '24 hours') as recent
      from app.redemptions where id = ${redemptionId} and partner_id = ${partnerId} for update`);
  if (!row || row.status !== "approved" || ("staffId" in by && row.staff_id !== by.staffId)) return "not_found";
  if (!row.recent) return "too_late";
  const staffId = "staffId" in by ? by.staffId : null;
  // The row is found by id alone: its created_at read back into JS would have lost microseconds.
  await tx.execute(sql`update app.redemptions set status = 'cancelled', cancelled_at = now(), cancelled_by = ${staffId}, cancel_reason = ${reason} where id = ${redemptionId}`);
  if (row.benefit_id) await tx.execute(sql`update app.benefits set redemptions_count = greatest(redemptions_count - 1, 0) where id = ${row.benefit_id}`);
  await tx.execute(sql`delete from app.courtesy_grants where redemption_id = ${redemptionId}`);
  const after = "staffId" in by ? { staff_id: by.staffId } : { by: "owner", owner_account_id: by.ownerAccountId, staff_id: row.staff_id };
  await tx.execute(sql`select app.write_audit('redemption.cancel', 'redemption', ${redemptionId}::uuid, ${row.school_id}::uuid, ${partnerId}::uuid, null,
    ${JSON.stringify(after)}::text::jsonb, ${reason})`);
  return "ok";
}

export async function recentSql(tx: SqlExecutor, device: CounterDevice, attendant: Attendant): Promise<RecentUse[]> {
  const rows = await tx.execute<{ id: string; created_at: string; member_code: string | null; title: string | null; saved: string; status: "approved" | "cancelled"; courtesy: boolean; time_zone: string | null }>(sql`
    select r.id, to_json(r.created_at) #>> '{}' as created_at, r.member_code, b.title, r.saved_amount::text as saved, r.status::text as status, r.courtesy, s.time_zone
      from app.redemptions r left join app.benefits b on b.id = r.benefit_id left join app.schools s on s.id = r.school_id
     where r.staff_id = ${attendant.id} and r.partner_id = ${device.partnerId} and r.status in ('approved', 'cancelled') and r.created_at > now() - interval '24 hours'
     order by r.created_at desc limit 100`);
  return rows.map((r) => ({
    id: r.id, createdAt: r.created_at, memberCode: r.member_code, benefitTitle: r.title ?? "Oferta removida", savedCents: Math.round(Number(r.saved) * 100),
    status: r.status, courtesy: r.courtesy, timeZone: r.time_zone, cancellable: r.status === "approved",
  }));
}

/** The file behind a counter photo link: only the CURRENT approved photo of a card at a school with an ACTIVE parceria with this ACTIVE store. */
export async function counterPhotoPathSql(tx: SqlExecutor, partnerId: string, photoId: string): Promise<string | null> {
  const [row] = await tx.execute<{ storage_path: string }>(sql`
    select mp.storage_path from app.member_photos mp
      join app.partnerships ps on ps.school_id = mp.school_id and ps.partner_id = ${partnerId} and ps.status = 'active'
      join app.partners p on p.id = ps.partner_id and p.status = 'active'
     where mp.id = ${photoId} and mp.status = 'approved' and mp.is_current and mp.file_deleted_at is null`);
  return row?.storage_path ?? null;
}

export type { Method };
