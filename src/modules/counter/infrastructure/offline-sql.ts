import { sql } from "drizzle-orm";
import { discountLabel, limitLabel, offerRuleLabel, scheduleLabel } from "@/modules/offers";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { Attendant, DeviceActor, OfflineCardRow, OfflineData, OfflineItemOutcome, OfflineOfferRow, OfflineUse } from "../application/ports";
import { normaliseOfflineCode, type OfflineRefusal } from "../domain/offline";
import { appliedDiscount } from "../domain/progressive";
import { computeSaving, maxPurchaseCents } from "../domain/savings";
import { audienceFits, benefitVerdict, cardProblems, type CardFacts, type DenyReason, type MemberKind, type MemberStatus } from "../domain/verdict";
import { cardByCodeAt, cardFactsOf, lockedOffer, offerFactsOf, type CardRow, type OfferRow } from "./counter-facts";
import { ipOf, money, savingBasis, scanBlock } from "./counter-sql";

/** D156 — the offline counter's statements, on the privileged connection with NO actor (like counter-sql.ts). */

type OfferListRow = Pick<OfferRow, "id" | "title" | "offer_type" | "discount_type" | "discount_value" | "audience" | "limit_rule" | "limit_qty" | "limit_scope" | "cooldown_hours" | "max_redemptions" | "valid_weekdays" | "valid_from_time" | "valid_to_time" | "starts_at" | "ends_at" | "winback_days" | "progressive_every" | "progressive_discount_value"> & { school_id: string; time_zone: string };

interface MemberRow {
  member_code: string; first_name: string; kind: MemberKind; status: MemberStatus; valid_until: string | null; expired: boolean; school_id: string;
  school_status: string; link_status: string | null; holder_status: string | null; holder_kind: "student" | "employee" | null;
}

/** null when the store's offline mode is off or the store is not active. Cards: the counter's own eligibility, one query; offers: one query. */
export async function snapshotDataSql(tx: SqlExecutor, device: DeviceActor): Promise<OfflineData | null> {
  const [flag] = await tx.execute<{ enabled: boolean }>(sql`select p.offline_counter_enabled as enabled from app.partners p where p.id = ${device.partnerId} and p.status = 'active'`);
  if (!flag?.enabled) return null;
  const cards: OfflineCardRow[] = [];
  // Only what eligibility needs (no visits, courtesy or photo columns, and the full name never leaves SQL): same facts as the counter's `cardProblems`.
  const members = await tx.execute<MemberRow & Record<string, unknown>>(sql`
    select m.member_code, (regexp_split_to_array(btrim(m.full_name, ' ' || chr(160)), '[[:space:]' || chr(160) || ']+'))[1] as first_name, m.kind::text as kind, m.status::text as status,
           to_char(m.valid_until, 'YYYY-MM-DD') as valid_until,
           (m.valid_until is not null and m.valid_until < (now() at time zone s.time_zone)::date) as expired,
           s.id as school_id, s.status::text as school_status, l.status::text as link_status, h.status::text as holder_status, h.kind::text as holder_kind
      from app.members m
      join app.schools s on s.id = m.school_id
      join app.partnerships ps on ps.school_id = m.school_id and ps.partner_id = ${device.partnerId} and ps.status = 'active'
      left join app.dependent_links l on l.member_id = m.id
      left join app.members h on h.id = l.holder_member_id
     where m.status = 'active'
       and exists (select 1 from app.member_photos mp where mp.member_id = m.id and mp.status = 'approved' and mp.is_current)
     order by m.created_at limit 50000`);
  for (const c of members) {
    const kind = c.kind === "dependent" ? c.holder_kind : c.kind;
    const facts: CardFacts = {
      status: c.status, kind: c.kind, expired: c.expired, photoApproved: true,
      dependentApproved: c.kind === "dependent" ? c.link_status === "approved" : null,
      holderActive: c.kind === "dependent" && c.link_status !== null ? c.holder_status === "active" : null,
      schoolActive: c.school_status === "active" || c.school_status === "trial", partnershipActive: true, storeActive: true,
    };
    if (!kind || cardProblems(facts).length > 0) continue;
    cards.push({ code: c.member_code, firstName: c.first_name, kind, dependent: c.kind === "dependent", validUntil: c.valid_until, schoolId: c.school_id });
  }
  const rows = await tx.execute<OfferListRow & Record<string, unknown>>(sql`
    select b.id, b.title, b.offer_type::text as offer_type, b.discount_type::text as discount_type, b.discount_value::text as discount_value, b.audiences as audience,
           b.limit_rule::text as limit_rule, b.limit_qty, b.limit_scope::text as limit_scope, b.cooldown_hours, b.max_redemptions, b.valid_weekdays,
           to_char(b.valid_from_time, 'HH24:MI') as valid_from_time, to_char(b.valid_to_time, 'HH24:MI') as valid_to_time,
           to_json(b.starts_at) #>> '{}' as starts_at, to_json(b.ends_at) #>> '{}' as ends_at, b.winback_days, b.progressive_every,
           b.progressive_discount_value::text as progressive_discount_value, b.school_id, s.time_zone
      from app.benefits b
      join app.partnerships ps on ps.school_id = b.school_id and ps.partner_id = b.partner_id and ps.status = 'active'
      join app.schools s on s.id = b.school_id
     where b.partner_id = ${device.partnerId} and b.status = 'active' and b.approval_status = 'approved' and (b.ends_at is null or b.ends_at > now())
     order by b.created_at`);
  const offers: OfflineOfferRow[] = rows.map((o) => {
    const rule = offerRuleLabel({ offerType: o.offer_type, discountType: o.discount_type, maxRedemptions: o.max_redemptions, winbackDays: o.winback_days, progressiveEvery: o.progressive_every, progressiveDiscountValue: o.progressive_discount_value, startsAt: o.starts_at, endsAt: o.ends_at }, o.time_zone);
    const schedule = `${limitLabel(o.limit_rule, o.limit_qty, o.limit_scope, o.cooldown_hours, o.max_redemptions)} · ${scheduleLabel(o.valid_weekdays.map(Number), o.valid_from_time, o.valid_to_time)}`;
    return { benefitId: o.id, schoolId: o.school_id, title: o.title, offerType: o.offer_type, discountText: discountLabel(o.discount_type, o.discount_value), rulesText: rule ? `${schedule} · ${rule}` : schedule, audience: o.audience };
  });
  return { cards, offers };
}

/**
 * What the card already used of the offer in the window that contained the use's own instant (a use dated yesterday is checked
 * against yesterday's window, which `lockedOffer` — anchored at now — never sees), bounded on both ends.
 */
async function usageAt(tx: SqlExecutor, offer: OfferRow, card: CardRow, at: string) {
  const [row] = await tx.execute<{ used: number; last_at: string | null; window_ends_at: string | null }>(sql`
    select u.used, to_json(u.last_at) #>> '{}' as last_at, to_json(w.ends_at) #>> '{}' as window_ends_at
      from app.benefits b
      left join lateral app_private.benefit_window_at(b.limit_rule, ${card.time_zone}::text, ${at}::timestamptz) w on true
      left join lateral (
        select count(*)::int as used, max(r.created_at) as last_at from app.redemptions r
         where r.benefit_id = b.id and r.status = 'approved'
           and ((b.limit_scope = 'member' and r.member_id = ${card.id}::uuid)
                or (b.limit_scope = 'family' and r.member_id in (select app_private.family_member_ids(${card.id}::uuid))))
           and (w.starts_at is null or r.created_at >= w.starts_at) and (w.ends_at is null or r.created_at < w.ends_at)
      ) u on true
     where b.id = ${offer.id}::uuid`);
  return row ?? null;
}

/** Why the use is refused, or null when it stands; reads the facts at the use's own instant, usage as the worse of that window and now. */
async function decide(tx: SqlExecutor, device: DeviceActor, item: OfflineUse, card: CardRow | null, outOfWindow: boolean) {
  if (!card) return { offer: null, refusal: "nao_encontrado" as OfflineRefusal };
  if (outOfWindow) return { offer: null, refusal: "offline_expired" as OfflineRefusal };
  const problems = cardProblems(cardFactsOf(card));
  if (problems.length > 0) return { offer: null, refusal: problems[0] as DenyReason };
  const offer = await lockedOffer(tx, device.partnerId, item.benefitId, card);
  if (!offer || offer.school_id !== card.school_id || !audienceFits(offer.audience, card.kind, card.holder_kind)) return { offer: null, refusal: "promocao_encerrada" as OfflineRefusal };
  const facts = offerFactsOf(offer, card);
  const then = await usageAt(tx, offer, card, item.at);
  const usage = then && then.used > facts.usage.used ? { used: then.used, lastAt: then.last_at ? new Date(then.last_at) : null, windowEndsAt: then.window_ends_at ? new Date(then.window_ends_at) : null } : facts.usage;
  const verdict = benefitVerdict({ ...facts, usage }, new Date(card.db_now));
  return { offer, refusal: verdict.ok ? null : verdict.reason };
}

/**
 * ONE transaction per item, for an attendant the caller already checked (active, enrolled on this device). A replay answers the
 * first result and writes nothing. Otherwise the anti-scan block of the online lookup runs first (a blocked batch stops), the
 * receipt is claimed (primary key = idempotency), the attempt is logged like an online lookup, and the card is read through an
 * ACTIVE parceria only. Approved = a redemption stamped `offline_validated` at the use's own instant; refused = `offline_invalidated`
 * with the reason (no row when the code is unknown: only the receipt). Notifications are the caller's, one per school per batch.
 */
export async function syncItemSql(tx: SqlExecutor, device: DeviceActor, staff: Attendant, item: OfflineUse, outOfWindow: boolean): Promise<OfflineItemOutcome> {
  const [done] = await tx.execute<{ result: "approved" | "refused"; reason: string | null }>(sql`
    select result, reason from app.offline_sync_receipts where partner_id = ${device.partnerId} and client_id = ${item.clientId}`);
  if (done) return { clientId: item.clientId, result: done.result, ...(done.reason ? { reason: done.reason as OfflineRefusal } : {}), duplicate: true };
  const blocked = await scanBlock(tx, device.partnerId, staff.id);
  if (blocked) return { blocked };
  const [claim] = await tx.execute<{ client_id: string }>(sql`
    insert into app.offline_sync_receipts (partner_id, client_id, result) values (${device.partnerId}, ${item.clientId}, 'refused')
    on conflict (partner_id, client_id) do nothing returning client_id`);
  if (!claim) return { clientId: item.clientId, result: "refused", duplicate: true };
  const code = normaliseOfflineCode(item.code);
  const card = code ? await cardByCodeAt(tx, device.partnerId, code, outOfWindow ? null : item.at) : null;
  if (item.inputDigest) {
    await tx.execute(sql`insert into app.redemption_attempts (partner_id, staff_id, input_digest, method, found, ip)
      values (${device.partnerId}, ${staff.id}, ${item.inputDigest}, 'member_code'::app.redemption_method, ${card !== null}, ${ipOf(device.requestIp)})`);
  }
  const { offer, refusal } = await decide(tx, device, item, card, outOfWindow);
  let redemptionId: string | null = null;
  const rowAt = outOfWindow ? null : item.at;
  if (card && !refusal && offer) {
    const basis = await savingBasis(tx, card.school_id, device.partnerId);
    const purchase = item.purchaseCents !== null && item.purchaseCents <= maxPurchaseCents(basis.avgTicketCents) ? item.purchaseCents : null;
    const applied = appliedDiscount({ offerType: offer.offer_type, discountValue: offer.discount_value, progressiveEvery: offer.progressive_every, progressiveDiscountValue: offer.progressive_discount_value }, offer.used_total);
    const saving = computeSaving({ discountType: offer.discount_type, discountValue: applied.value, purchaseCents: purchase, avgTicketCents: basis.avgTicketCents });
    const [row] = await tx.execute<{ id: string }>(sql`
      insert into app.redemptions (created_at, school_id, partner_id, location_id, benefit_id, member_id, member_kind, member_code, staff_id, method, status,
                                   purchase_amount, discount_amount, saved_amount, value_mode, photo_confirmed, offline_validated, synced_at)
      values (${rowAt}::timestamptz, ${card.school_id}, ${device.partnerId}, ${staff.locationId}, ${offer.id}, ${card.id}, ${card.kind}::app.member_kind, ${card.member_code}, ${staff.id},
              'member_code', 'approved', ${purchase === null ? null : money(purchase)}::numeric, ${money(saving.savedCents)}::numeric, ${money(saving.savedCents)}::numeric,
              ${saving.mode}::app.value_mode, false, true, now())
      returning id`);
    redemptionId = row?.id ?? null;
    await tx.execute(sql`update app.benefits set redemptions_count = redemptions_count + 1 where id = ${offer.id}`);
  } else if (card && refusal) {
    const [row] = await tx.execute<{ id: string }>(sql`
      insert into app.redemptions (created_at, school_id, partner_id, location_id, benefit_id, member_id, member_kind, member_code, staff_id, method, status, deny_reason,
                                   photo_confirmed, offline_validated, synced_at)
      values (coalesce(${rowAt}::timestamptz, now()), ${card.school_id}, ${device.partnerId}, ${staff.locationId}, ${offer?.id ?? null}, ${card.id}, ${card.kind}::app.member_kind, ${card.member_code},
              ${staff.id}, 'member_code', 'offline_invalidated', ${refusal}::app.deny_reason, false, true, now())
      returning id`);
    redemptionId = row?.id ?? null;
  }
  const result = refusal ? "refused" : "approved";
  await tx.execute(sql`update app.offline_sync_receipts set result = ${result}, reason = ${refusal}, redemption_id = ${redemptionId}
    where partner_id = ${device.partnerId} and client_id = ${item.clientId}`);
  return {
    clientId: item.clientId, result, ...(refusal ? { reason: refusal } : {}), duplicate: false,
    ...(refusal && card ? { refusedCard: { schoolId: card.school_id, code: card.member_code } } : {}),
  };
}

export async function notifyRefusedSql(tx: SqlExecutor, device: DeviceActor, schoolId: string, count: number, body: string): Promise<void> {
  await tx.execute(sql`select app_private.notify_offline_refused(${device.partnerId}::uuid, ${schoolId}::uuid, ${body}, ${count}::integer)`);
}

export async function recordSyncSql(tx: SqlExecutor, device: DeviceActor, counts: { approved: number; refused: number; duplicates: number }): Promise<void> {
  await tx.execute(sql`select app.write_audit('counter.offline_synced', 'partner', ${device.partnerId}::uuid, null, ${device.partnerId}::uuid, null,
    ${JSON.stringify({ ...counts, device: device.deviceId })}::text::jsonb, null)`);
}
