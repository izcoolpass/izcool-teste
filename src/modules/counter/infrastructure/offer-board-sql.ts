import { sql } from "drizzle-orm";
import { TERMS_COLUMNS, termsOf, type TermsRow } from "@/modules/offers";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { Attendant, OfferBoardData } from "../application/ports";

type BoardRow = TermsRow & {
  id: string; school_id: string; school_name: string; time_zone: string; title: string; description: string | null; terms: string | null; status: string; approval: string; partnership: string;
  partnership_at: string | null; first_live_at: string | null; changed_at: string | null; status_at: string | null; reviewed_at: string | null;
};

/**
 * D166 — the store's parcerias and offers, with when each thing last happened, in three fixed
 * statements. The audit rows (`entity, entity_id` is indexed) are the record of every change. An offer
 * with no audit row (created by a script) counts as valid since it was created.
 */
export async function offerBoardSql(tx: SqlExecutor, partnerId: string, attendant: Attendant): Promise<OfferBoardData> {
  const schools = await tx.execute<{ id: string; name: string; status: "active" | "paused" }>(sql`
    select s.id, s.name, ps.status::text as status from app.partnerships ps join app.schools s on s.id = ps.school_id
     where ps.partner_id = ${partnerId}::uuid and ps.status in ('active', 'paused') order by s.name`);
  const offers = await tx.execute<BoardRow>(sql`
    select b.id, b.school_id, s.name as school_name, s.time_zone, b.title, b.description, b.terms, b.status::text as status, b.approval_status::text as approval,
           ps.status::text as partnership, to_json(h.changed_at) #>> '{}' as partnership_at,
           to_json(coalesce(a.first_live, case when b.approval_status = 'approved' then b.created_at end)) #>> '{}' as first_live_at,
           to_json(a.updated_at) #>> '{}' as changed_at, to_json(a.status_at) #>> '{}' as status_at, to_json(a.reviewed_at) #>> '{}' as reviewed_at, ${TERMS_COLUMNS}
      from app.benefits b
      join app.partnerships ps on ps.id = b.partnership_id
      join app.schools s on s.id = b.school_id
      left join lateral (select max(changed_at) as changed_at from app.partnership_status_history where partnership_id = ps.id) h on true
      left join lateral (
        select min(l.created_at) filter (where l.after ->> 'approval' = 'approved') as first_live,
               max(l.created_at) filter (where l.action = 'benefit.update') as updated_at,
               max(l.created_at) filter (where l.action = 'benefit.status') as status_at,
               max(l.created_at) filter (where l.action = 'benefit.review') as reviewed_at
          from app.audit_logs l where l.entity = 'benefit' and l.entity_id = b.id) a on true
     where b.partner_id = ${partnerId}::uuid
     order by (b.status = 'active') desc, b.created_at desc limit 300`);
  const [staff] = await tx.execute<{ seen: string }>(sql`
    select to_json(coalesce(offers_seen_at, created_at)) #>> '{}' as seen from app.partner_staff where id = ${attendant.id}::uuid and partner_id = ${partnerId}::uuid`);
  return {
    schools: [...schools],
    seenAt: staff?.seen ?? null,
    offers: offers.map((o) => ({
      id: o.id, schoolId: o.school_id, schoolName: o.school_name, timeZone: o.time_zone, title: o.title, description: o.description, conditions: o.terms, terms: termsOf(o),
      facts: {
        status: o.status, approval: o.approval, partnership: o.partnership, endsAt: o.ends_at, firstLiveAt: o.first_live_at, updatedAt: o.changed_at,
        statusAt: o.status_at, reviewedAt: o.reviewed_at, partnershipAt: o.partnership_at,
      },
    })),
  };
}

export async function markOffersSeenSql(tx: SqlExecutor, partnerId: string, attendant: Attendant): Promise<void> {
  await tx.execute(sql`update app.partner_staff set offers_seen_at = now() where id = ${attendant.id}::uuid and partner_id = ${partnerId}::uuid`);
}
