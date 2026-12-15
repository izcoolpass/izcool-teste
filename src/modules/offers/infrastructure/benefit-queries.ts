import "server-only";
import { sql } from "drizzle-orm";
import type { AudienceGroup } from "@/shared/domain/audience";
import type { ClientKind } from "@/shared/domain/client-terms";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import type { OfferPartnership, OfferTerms, SchoolBenefit, StoreBenefit } from "../application/read-models";
import type { BenefitStatus, DiscountType, LimitRule, LimitScope, OfferType, ReviewStatus } from "../domain/types";
import { schoolsWithDependents } from "./privileged-dependents-flag";

/** Read models for the store's own list and the school's moderation list. Every query runs as the viewer's session (RLS). */

export type TermsRow = {
  offer_type: OfferType; discount_type: DiscountType; discount_value: string | null; audience: AudienceGroup[]; client_kind: ClientKind; limit_rule: LimitRule; limit_qty: number;
  limit_scope: LimitScope; cooldown_hours: number | null; max_redemptions: number | null; winback_days: number | null; progressive_every: number | null;
  progressive_discount_value: string | null; valid_weekdays: number[];
  valid_from_time: string | null; valid_to_time: string | null; starts_at: string | null; ends_at: string | null;
};

/** The columns of OfferTerms, for `b` = app.benefits. Times come back as "HH:MM", instants as ISO. */
export const TERMS_COLUMNS = sql`
  b.offer_type::text as offer_type, b.discount_type::text as discount_type, b.discount_value::text as discount_value, b.audiences as audience, (select cs.kind::text from app.schools cs where cs.id = b.school_id) as client_kind,
  b.limit_rule::text as limit_rule, b.limit_qty, b.limit_scope::text as limit_scope, b.cooldown_hours, b.max_redemptions, b.winback_days, b.progressive_every, b.progressive_discount_value::text as progressive_discount_value, b.valid_weekdays,
  to_char(b.valid_from_time, 'HH24:MI') as valid_from_time, to_char(b.valid_to_time, 'HH24:MI') as valid_to_time,
  to_json(b.starts_at) #>> '{}' as starts_at, to_json(b.ends_at) #>> '{}' as ends_at`;

export function termsOf(r: TermsRow): OfferTerms {
  return {
    offerType: r.offer_type, discountType: r.discount_type, discountValue: r.discount_value, audience: [...r.audience], clientKind: r.client_kind ?? "school", limitRule: r.limit_rule,
    limitQty: r.limit_qty, limitScope: r.limit_scope, cooldownHours: r.cooldown_hours, maxRedemptions: r.max_redemptions,
    winbackDays: r.winback_days, progressiveEvery: r.progressive_every, progressiveDiscountValue: r.progressive_discount_value,
    validWeekdays: [...r.valid_weekdays].map(Number), validFromTime: r.valid_from_time, validToTime: r.valid_to_time, startsAt: r.starts_at, endsAt: r.ends_at,
  };
}

type StoreRow = TermsRow & {
  id: string; partnership_id: string; school_id: string; school_name: string; time_zone: string; title: string; description: string | null; terms: string | null;
  status: BenefitStatus; approval: ReviewStatus; review_note: string | null; redemptions_count: number; notify_members: boolean; starts_local: string | null; ends_local: string | null;
};

/** The parcerias the store can create offers for now (active ones). */
export async function offerPartnerships(viewer: SessionIdentity, partnerId: string): Promise<OfferPartnership[]> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<{ id: string; school_id: string; school_name: string; kind: ClientKind }>(sql`
      select ps.id, s.id as school_id, s.name as school_name, s.kind::text as kind from app.partnerships ps join app.schools s on s.id = ps.school_id
       where ps.partner_id = ${partnerId} and ps.status = 'active' order by s.name`),
  );
  const dependents = await schoolsWithDependents(partnerId);
  return rows.map((r) => ({ id: r.id, schoolName: r.school_name, clientKind: r.kind, dependents: dependents.has(r.school_id) }));
}

/** The store's offers, newest first; archived ones last. `benefitId` narrows to one (the edit form). */
export async function storeBenefits(viewer: SessionIdentity, partnerId: string, benefitId?: string): Promise<StoreBenefit[]> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<StoreRow>(sql`
      select b.id, b.partnership_id, b.school_id, s.name as school_name, s.time_zone, b.title, b.description, b.terms, b.status::text as status,
             b.approval_status::text as approval, b.review_note, b.redemptions_count, b.notify_members,
             to_char(b.starts_at at time zone s.time_zone, 'YYYY-MM-DD"T"HH24:MI') as starts_local,
             to_char(b.ends_at at time zone s.time_zone, 'YYYY-MM-DD"T"HH24:MI') as ends_local, ${TERMS_COLUMNS}
        from app.benefits b join app.schools s on s.id = b.school_id
       where b.partner_id = ${partnerId} and (${benefitId ?? null}::uuid is null or b.id = ${benefitId ?? null}::uuid)
       order by (b.status = 'archived'), b.created_at desc
       limit 200`),
  );
  const dependents = await schoolsWithDependents(partnerId);
  return rows.map((r) => ({
    ...termsOf(r), id: r.id, partnershipId: r.partnership_id, schoolName: r.school_name, timeZone: r.time_zone, title: r.title, description: r.description,
    terms: r.terms, status: r.status, approval: r.approval, reviewNote: r.review_note, redemptionsCount: r.redemptions_count, notifyMembers: r.notify_members,
    startsAtLocal: r.starts_local, endsAtLocal: r.ends_local, dependents: dependents.has(r.school_id),
  }));
}

type SchoolRow = TermsRow & {
  id: string; partner_id: string; trade_name: string; logo_path: string | null; time_zone: string; title: string; description: string | null; terms: string | null;
  status: BenefitStatus; approval: ReviewStatus; review_note: string | null; created_at: string;
};

/** The school's offers: waiting for review first, then the rest, newest first. */
export async function schoolBenefits(viewer: SessionIdentity, schoolId: string, logoUrl: (path: string) => string): Promise<SchoolBenefit[]> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<SchoolRow>(sql`
      select b.id, b.partner_id, p.trade_name, p.logo_path, s.time_zone, b.title, b.description, b.terms, b.status::text as status,
             b.approval_status::text as approval, b.review_note, to_json(b.created_at) #>> '{}' as created_at, ${TERMS_COLUMNS}
        from app.benefits b join app.partners p on p.id = b.partner_id join app.schools s on s.id = b.school_id
       where b.school_id = ${schoolId} and b.status <> 'archived'
       order by (b.approval_status = 'pending') desc, b.created_at desc
       limit 200`),
  );
  return rows.map((r) => ({
    ...termsOf(r), id: r.id, partnerId: r.partner_id, tradeName: r.trade_name, logoUrl: r.logo_path ? logoUrl(r.logo_path) : null, timeZone: r.time_zone,
    title: r.title, description: r.description, terms: r.terms, status: r.status, approval: r.approval, reviewNote: r.review_note, createdAt: r.created_at,
  }));
}
