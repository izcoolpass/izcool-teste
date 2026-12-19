import { sql, type SQL } from "drizzle-orm";
import { discountLabel, limitLabel, offerRuleLabel, OFFER_TYPE_LABEL, scheduleLabel } from "@/modules/offers";
import type { AudienceGroup } from "@/shared/domain/audience";
import type { ClientKind } from "@/shared/domain/client-terms";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { LookupCard, OfferLine, OfferVerdictView } from "../application/ports";
import { appliedDiscount, progressiveNote } from "../domain/progressive";
import {
  audienceFits, benefitVerdict, cardProblems, courtesyFor, type BenefitVerdict, type CardFacts, type CourtesyReason, type DenyReason, type MemberKind, type MissingPhoto, type MemberStatus, type OfferFacts, type OfferKind,
  type LimitRuleName,
} from "../domain/verdict";

/**
 * What the counter engine reads about cards and the offers of one store at their schools, on the
 * privileged connection. Lookup (what to show) and confirm (repeat under lock) run exactly the same
 * facts through exactly the same pure verdict.
 */

export interface CardRow {
  id: string; kind: MemberKind; status: MemberStatus; full_name: string; member_code: string; birth_date: string; valid_until: string | null;
  school_id: string; school_name: string; client_kind: ClientKind; time_zone: string; school_status: string; partnership_status: string; store_status: string;
  link_status: string | null; holder_status: string | null; holder_kind: "student" | "employee" | null; expired: boolean; photo_id: string | null; missing_photo: MissingPhoto | null; birth_month: boolean; local_dow: number; local_minutes: number;
  visits: number; last_visit_at: string | null; courtesy_used: boolean; value_mode: "estimated" | "real"; db_now: string;
}

/**
 * Why a member has no approved current photo, null when there is one: 'pending' (waiting), 'rejected' (the latest
 * non-draft photo was refused) or 'never_sent' (a draft counts as never sent). Never selects the rejection reason.
 */
export const missingPhotoSql = (memberId: SQL) => sql`(case
  when exists (select 1 from app.member_photos mp where mp.member_id = ${memberId} and mp.status = 'approved' and mp.is_current) then null
  when exists (select 1 from app.member_photos mp where mp.member_id = ${memberId} and mp.status = 'pending' and mp.is_current) then 'pending'
  when (select mp.status::text from app.member_photos mp where mp.member_id = ${memberId} and mp.status <> 'draft' order by mp.created_at desc limit 1) = 'rejected' then 'rejected'
  else 'never_sent' end)`;

/** The card's columns with the school's clock read at `at` (`now()` for the counter, the use's own instant for an offline sync). */
const cardColumns = (at: SQL) => sql`
  m.id, m.kind::text as kind, m.status::text as status, m.full_name, m.member_code, to_char(m.birth_date, 'YYYY-MM-DD') as birth_date,
  to_char(m.valid_until, 'YYYY-MM-DD') as valid_until, s.id as school_id, s.name as school_name, s.kind::text as client_kind, s.time_zone, s.status::text as school_status,
  ps.status::text as partnership_status, p.status::text as store_status, l.status::text as link_status, h.status::text as holder_status, h.kind::text as holder_kind,
  (m.valid_until is not null and m.valid_until < (${at} at time zone s.time_zone)::date) as expired,
  (select mp.id from app.member_photos mp where mp.member_id = m.id and mp.status = 'approved' and mp.is_current limit 1) as photo_id,
  ${missingPhotoSql(sql`m.id`)} as missing_photo,
  (extract(month from (${at} at time zone s.time_zone)) = extract(month from m.birth_date)) as birth_month,
  extract(dow from (${at} at time zone s.time_zone))::int as local_dow,
  (extract(hour from (${at} at time zone s.time_zone)) * 60 + extract(minute from (${at} at time zone s.time_zone)))::int as local_minutes,
  v.visits, to_json(v.last_visit_at) #>> '{}' as last_visit_at,
  exists (select 1 from app.courtesy_grants cg where cg.member_id = m.id) as courtesy_used, ss.value_capture_mode::text as value_mode, to_json(${at}) #>> '{}' as db_now`;

const CARD_COLUMNS = cardColumns(sql`now()`);

/**
 * Cards this store may see: those of a school it has a parceria with. `activeOnly` (lookup, photo)
 * demands that parceria be ACTIVE: a pending, paused or ended one shows nothing, not even the name.
 * Confirm reads without it, so a parceria that changed between lookup and confirm comes back as a
 * denial (`parceria_encerrada`) rather than as a missing card.
 */
function cardsFrom(partnerId: string, activeOnly: boolean) {
  return sql`
    from app.members m
    join app.schools s on s.id = m.school_id
    join app.school_settings ss on ss.school_id = s.id
    join app.partnerships ps on ps.school_id = m.school_id and ps.partner_id = ${partnerId} ${activeOnly ? sql`and ps.status = 'active'` : sql``}
    join app.partners p on p.id = ps.partner_id
    left join app.dependent_links l on l.member_id = m.id
    left join app.members h on h.id = l.holder_member_id
    left join lateral (select count(*)::int as visits, max(r.created_at) as last_visit_at from app.redemptions r
                        where r.member_id = m.id and r.partner_id = ${partnerId} and r.status = 'approved') v on true`;
}

export async function cardsByCpf(tx: SqlExecutor, partnerId: string, cpfDigest: string): Promise<CardRow[]> {
  return tx.execute<CardRow & Record<string, unknown>>(sql`select ${CARD_COLUMNS} ${cardsFrom(partnerId, true)} where m.cpf_digest = ${cpfDigest} order by m.created_at limit 10`);
}

export async function cardsByCode(tx: SqlExecutor, partnerId: string, code: string): Promise<CardRow[]> {
  return tx.execute<CardRow & Record<string, unknown>>(sql`select ${CARD_COLUMNS} ${cardsFrom(partnerId, true)} where m.member_code = ${code} limit 1`);
}

/** D156 — the card of a pending offline use, through an ACTIVE parceria like the online lookup (an ended one answers not-found), with the school's clock at the use's own instant. */
export async function cardByCodeAt(tx: SqlExecutor, partnerId: string, code: string, at: string | null): Promise<CardRow | null> {
  const clock = at === null ? sql`now()` : sql`${at}::timestamptz`;
  const [row] = await tx.execute<CardRow & Record<string, unknown>>(sql`select ${cardColumns(clock)} ${cardsFrom(partnerId, true)} where m.member_code = ${code} limit 1`);
  return row ?? null;
}

/** One card for the confirmation, whatever the parceria's status (see `cardsFrom`). */
export async function cardById(tx: SqlExecutor, partnerId: string, memberId: string): Promise<CardRow | null> {
  const [row] = await tx.execute<CardRow & Record<string, unknown>>(sql`select ${CARD_COLUMNS} ${cardsFrom(partnerId, false)} where m.id = ${memberId}`);
  return row ?? null;
}

export function cardFactsOf(c: CardRow): CardFacts {
  return {
    status: c.status, kind: c.kind, expired: c.expired, photoApproved: c.photo_id !== null,
    dependentApproved: c.kind === "dependent" ? c.link_status === "approved" : null,
    holderActive: c.kind === "dependent" && c.link_status !== null ? c.holder_status === "active" : null,
    schoolActive: c.school_status === "active" || c.school_status === "trial",
    partnershipActive: c.partnership_status === "active",
    storeActive: c.store_status === "active",
  };
}

export interface OfferRow {
  id: string; title: string; offer_type: OfferKind; discount_type: "percent" | "fixed" | "gift" | "combo"; discount_value: string | null;
  audience: AudienceGroup[]; limit_rule: LimitRuleName; limit_qty: number; limit_scope: "member" | "family"; cooldown_hours: number | null;
  max_redemptions: number | null; redemptions_count: number; valid_weekdays: number[]; valid_from_time: string | null; valid_to_time: string | null;
  starts_at: string | null; ends_at: string | null; used: number; last_at: string | null; window_ends_at: string | null;
  winback_days: number | null; progressive_every: number | null; progressive_discount_value: string | null;
  /** Approved uses of THIS offer by THIS card, ever (only counted for progressiva; 0 otherwise). */
  used_total: number;
}

const OFFER_COLUMNS = sql`
  b.id, b.title, b.offer_type::text as offer_type, b.discount_type::text as discount_type, b.discount_value::text as discount_value,
  b.audiences as audience, b.limit_rule::text as limit_rule, b.limit_qty, b.limit_scope::text as limit_scope, b.cooldown_hours,
  b.max_redemptions, b.redemptions_count, b.valid_weekdays, to_char(b.valid_from_time, 'HH24:MI') as valid_from_time,
  to_char(b.valid_to_time, 'HH24:MI') as valid_to_time, to_json(b.starts_at) #>> '{}' as starts_at, to_json(b.ends_at) #>> '{}' as ends_at,
  b.winback_days, b.progressive_every, b.progressive_discount_value::text as progressive_discount_value,
  u.used, to_json(u.last_at) #>> '{}' as last_at, to_json(w.ends_at) #>> '{}' as window_ends_at, t.total as used_total`;

/** What this card (or its household, for family offers) already used of each offer, in the school's own calendar. */
function usageJoins(memberId: SQL, timeZone: SQL) {
  return sql`
    left join lateral app_private.benefit_window(b.limit_rule, ${timeZone}) w on true
    left join lateral (
      select count(*)::int as used, max(r.created_at) as last_at from app.redemptions r
       where r.benefit_id = b.id and r.status = 'approved'
         and ((b.limit_scope = 'member' and r.member_id = ${memberId})
              or (b.limit_scope = 'family' and r.member_id in (select app_private.family_member_ids(${memberId}))))
         and (w.starts_at is null or r.created_at >= w.starts_at)
    ) u on true
    left join lateral (
      select count(*)::int as total from app.redemptions r
       where b.offer_type = 'progressiva' and r.benefit_id = b.id and r.member_id = ${memberId} and r.status = 'approved'
    ) t on true`;
}

const LIVE_OFFER = sql`b.status = 'active' and b.approval_status = 'approved'`;

/**
 * The store's live offers (active, approved, not over) at the school of EVERY given card, in one
 * query, grouped by card. Each card brings its own usage and its school's own calendar.
 */
export async function offersForCards(tx: SqlExecutor, partnerId: string, cards: readonly Pick<CardRow, "id" | "school_id" | "time_zone">[]): Promise<Map<string, OfferRow[]>> {
  const byCard = new Map<string, OfferRow[]>(cards.map((c) => [c.id, []]));
  if (cards.length === 0) return byCard;
  const values = sql.join(cards.map((c) => sql`(${c.id}::uuid, ${c.school_id}::uuid, ${c.time_zone}::text)`), sql`, `);
  const rows = await tx.execute<OfferRow & { member_id: string } & Record<string, unknown>>(sql`
    select c.member_id, ${OFFER_COLUMNS}
      from (values ${values}) as c(member_id, school_id, time_zone)
      join app.benefits b on b.school_id = c.school_id and b.partner_id = ${partnerId} and ${LIVE_OFFER} and (b.ends_at is null or b.ends_at > now())
      ${usageJoins(sql`c.member_id`, sql`c.time_zone`)}
     order by b.created_at`);
  for (const { member_id, ...offer } of rows) byCard.get(member_id)?.push(offer as unknown as OfferRow);
  return byCard;
}

/** One offer of the store, locked for the confirmation (`for update` on the benefit row only). */
export async function lockedOffer(tx: SqlExecutor, partnerId: string, benefitId: string, card: Pick<CardRow, "id" | "time_zone">): Promise<(OfferRow & { school_id: string }) | null> {
  await tx.execute(sql`select 1 from app.benefits where id = ${benefitId} and partner_id = ${partnerId} and status = 'active' and approval_status = 'approved' for update`);
  const [row] = await tx.execute<OfferRow & { school_id: string } & Record<string, unknown>>(sql`
    select ${OFFER_COLUMNS}, b.school_id from app.benefits b ${usageJoins(sql`${card.id}::uuid`, sql`${card.time_zone}::text`)}
     where b.id = ${benefitId} and b.partner_id = ${partnerId} and ${LIVE_OFFER}`);
  return row ?? null;
}

const minutes = (hhmm: string | null) => (hhmm === null ? null : Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)));
const date = (iso: string | null) => (iso === null ? null : new Date(iso));

export function offerFactsOf(o: OfferRow, card: CardRow): OfferFacts {
  return {
    offerType: o.offer_type, audience: o.audience, limitRule: o.limit_rule, limitQty: o.limit_qty, cooldownHours: o.cooldown_hours, maxRedemptions: o.max_redemptions,
    redemptionsCount: o.redemptions_count, validWeekdays: o.valid_weekdays.map(Number), fromMinutes: minutes(o.valid_from_time), toMinutes: minutes(o.valid_to_time),
    startsAt: date(o.starts_at), endsAt: date(o.ends_at),
    local: { weekday: card.local_dow, minutes: card.local_minutes, birthMonth: card.birth_month },
    usage: { used: o.used, lastAt: date(o.last_at), windowEndsAt: date(o.window_ends_at) },
    firstVisit: card.visits === 0, winbackDays: o.winback_days, lastVisitAt: date(card.last_visit_at),
  };
}

const viewOf = (v: BenefitVerdict): OfferVerdictView => (v.ok ? { ok: true } : { ok: false, reason: v.reason, nextAt: v.nextAt?.toISOString() ?? null, detail: v.detail ?? null });

/** A card with its problems and the verdict for each offer that fits its kind. */
export function lookupCardOf(card: CardRow, offers: readonly OfferRow[]): LookupCard {
  const problems: DenyReason[] = cardProblems(cardFactsOf(card));
  const now = new Date(card.db_now);
  const courtesyReason: CourtesyReason | null = courtesyFor(problems);
  const lines: OfferLine[] = offers
    .filter((o) => audienceFits(o.audience, card.kind, card.holder_kind))
    .map((o) => {
      const applied = appliedDiscount({ offerType: o.offer_type, discountValue: o.discount_value, progressiveEvery: o.progressive_every, progressiveDiscountValue: o.progressive_discount_value }, o.used_total);
      const rule = offerRuleLabel({ offerType: o.offer_type, discountType: o.discount_type, maxRedemptions: o.max_redemptions, winbackDays: o.winback_days, progressiveEvery: o.progressive_every, progressiveDiscountValue: o.progressive_discount_value, startsAt: o.starts_at, endsAt: o.ends_at }, card.time_zone);
      const schedule = `${limitLabel(o.limit_rule, o.limit_qty, o.limit_scope, o.cooldown_hours, o.max_redemptions)} · ${scheduleLabel(o.valid_weekdays.map(Number), o.valid_from_time, o.valid_to_time)}`;
      return {
        benefitId: o.id, title: o.title, offerType: o.offer_type, typeLabel: OFFER_TYPE_LABEL[o.offer_type], discountText: discountLabel(o.discount_type, applied.value), rulesText: rule ? `${schedule} · ${rule}` : schedule,
        note: applied.bigger && applied.value ? progressiveNote(applied.nth, o.discount_type, applied.value) : null,
        verdict: viewOf(benefitVerdict(offerFactsOf(o, card), now)),
      };
    });
  return {
    memberId: card.id, schoolId: card.school_id, name: card.full_name, code: card.member_code, birthDate: card.birth_date, kind: card.kind, schoolName: card.school_name, clientKind: card.client_kind, timeZone: card.time_zone,
    validUntil: card.valid_until, photoId: card.photo_id, missingPhoto: card.missing_photo, problems, visitNumber: card.visits + 1, lastVisitAt: card.last_visit_at,
    courtesy: card.courtesy_used ? null : courtesyReason, courtesyUsed: card.courtesy_used && courtesyReason !== null, valueMode: card.value_mode, offers: lines,
  };
}
