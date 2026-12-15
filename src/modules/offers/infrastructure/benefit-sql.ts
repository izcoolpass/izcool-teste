import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { BenefitInput } from "../domain/benefit";
import type { BenefitStatus, ReviewStatus } from "../domain/types";

/**
 * Offer writes inside the caller's transaction, as the caller's own session: RLS lets only the
 * owner create and edit its offers (an ACTIVE parceria for new ones) and only the school moderate
 * them; the guard trigger owns approval, the monthly cap and the fixed rules of each type.
 */

const audit = (tx: SqlExecutor, action: string, benefitId: string, partnerId: string, schoolId: string | null, before: object | null, after: object) =>
  tx.execute(sql`select app.write_audit(${action}, 'benefit', ${benefitId}::uuid, ${schoolId}::uuid, ${partnerId}::uuid,
    ${before === null ? null : JSON.stringify(before)}::text::jsonb, ${JSON.stringify(after)}::text::jsonb, null)`);

// A wall-clock value travels as TEXT: a typed timestamp parameter would be run through `new Date(...)`
// by the driver and shift with the server's own time zone.
const weekdays = (days: readonly number[]) => sql`(select array_agg(d::smallint order by d::smallint) from jsonb_array_elements_text(${JSON.stringify(days)}::text::jsonb) d)`;

/** The columns an offer writes, as one list of values; wall-clock dates become instants in the SCHOOL's zone. */
function values(input: BenefitInput) {
  return {
    title: input.title, description: input.description, terms: input.terms,
    type: sql`${input.offerType}::app.offer_type`, discountType: sql`${input.discountType}::app.discount_type`,
    discountValue: sql`${input.discountValue}::numeric`, audience: sql`(select array_agg(g) from jsonb_array_elements_text(${JSON.stringify(input.audience)}::text::jsonb) g)`,
    limitRule: sql`${input.limitRule}::app.limit_rule`, limitQty: input.limitQty, limitScope: sql`${input.limitScope}::app.limit_scope`,
    cooldown: input.cooldownHours, weekdays: weekdays(input.validWeekdays),
    from: sql`${input.validFromTime}::time`, to: sql`${input.validToTime}::time`, max: input.maxRedemptions,
    winback: sql`${input.winbackDays}::smallint`, every: sql`${input.progressiveEvery}::smallint`, bigger: sql`${input.progressiveDiscountValue}::numeric`,
    notify: sql`${input.notifyMembers}::boolean`,
  };
}

export async function createBenefitSql(tx: SqlExecutor, partnerId: string, input: BenefitInput & { partnershipId: string }): Promise<{ id: string; approval: ReviewStatus } | "partnership_not_found"> {
  const v = values(input);
  const [row] = await tx.execute<{ id: string; school_id: string; approval: ReviewStatus }>(sql`
    insert into app.benefits (partnership_id, school_id, partner_id, title, description, terms, offer_type, discount_type, discount_value, audiences,
                              limit_rule, limit_qty, limit_scope, cooldown_hours, valid_weekdays, valid_from_time, valid_to_time, starts_at, ends_at, max_redemptions,
                              winback_days, progressive_every, progressive_discount_value, notify_members)
    select ps.id, ps.school_id, ps.partner_id, ${v.title}, ${v.description}, ${v.terms}, ${v.type}, ${v.discountType}, ${v.discountValue}, ${v.audience},
           ${v.limitRule}, ${v.limitQty}, ${v.limitScope}, ${v.cooldown}, ${v.weekdays}, ${v.from}, ${v.to},
           (${input.startsAtLocal}::text::timestamp at time zone s.time_zone), (${input.endsAtLocal}::text::timestamp at time zone s.time_zone), ${v.max},
           ${v.winback}, ${v.every}, ${v.bigger}, ${v.notify}
      from app.partnerships ps join app.schools s on s.id = ps.school_id
     where ps.id = ${input.partnershipId} and ps.partner_id = ${partnerId} and ps.status = 'active'
    returning id, school_id, approval_status::text as approval`);
  if (!row) return "partnership_not_found";
  // The audit scope guard lets a store name only itself: the school travels in the payload.
  await audit(tx, "benefit.create", row.id, partnerId, null, null, { school_id: row.school_id, title: input.title, offer_type: input.offerType, approval: row.approval });
  return { id: row.id, approval: row.approval };
}

export async function updateBenefitSql(tx: SqlExecutor, partnerId: string, benefitId: string, input: BenefitInput): Promise<{ approval: ReviewStatus } | "not_found"> {
  const v = values(input);
  const [before] = await tx.execute<{ approval: ReviewStatus }>(sql`select approval_status::text as approval from app.benefits where id = ${benefitId} and partner_id = ${partnerId} for update`);
  if (!before) return "not_found";
  const [row] = await tx.execute<{ school_id: string; approval: ReviewStatus }>(sql`
    update app.benefits b
       set title = ${v.title}, description = ${v.description}, terms = ${v.terms}, offer_type = ${v.type}, discount_type = ${v.discountType},
           discount_value = ${v.discountValue}, audiences = ${v.audience}, limit_rule = ${v.limitRule}, limit_qty = ${v.limitQty}, limit_scope = ${v.limitScope},
           cooldown_hours = ${v.cooldown}, valid_weekdays = ${v.weekdays}, valid_from_time = ${v.from}, valid_to_time = ${v.to},
           starts_at = (${input.startsAtLocal}::text::timestamp at time zone s.time_zone), ends_at = (${input.endsAtLocal}::text::timestamp at time zone s.time_zone),
           max_redemptions = ${v.max}, winback_days = ${v.winback}, progressive_every = ${v.every}, progressive_discount_value = ${v.bigger},
           notify_members = ${v.notify}
      from app.schools s
     where b.id = ${benefitId} and b.partner_id = ${partnerId} and s.id = b.school_id
    returning b.school_id, b.approval_status::text as approval`);
  if (!row) return "not_found";
  await audit(tx, "benefit.update", benefitId, partnerId, null, { approval: before.approval }, { school_id: row.school_id, title: input.title, approval: row.approval });
  return { approval: row.approval };
}

export async function setBenefitStatusSql(tx: SqlExecutor, partnerId: string, benefitId: string, status: Exclude<BenefitStatus, "draft">): Promise<"ok" | "not_found"> {
  const [current] = await tx.execute<{ school_id: string; status: BenefitStatus }>(sql`
    select school_id, status::text as status from app.benefits where id = ${benefitId} and partner_id = ${partnerId} for update`);
  // An archived offer stays archived: the history of uses keeps pointing at it.
  if (!current || current.status === "archived") return "not_found";
  const updated = await tx.execute(sql`update app.benefits set status = ${status}::app.benefit_status where id = ${benefitId} and partner_id = ${partnerId} returning id`);
  if (updated.length === 0) return "not_found";
  await audit(tx, "benefit.status", benefitId, partnerId, null, { status: current.status }, { school_id: current.school_id, status });
  return "ok";
}

export async function reviewBenefitSql(tx: SqlExecutor, schoolId: string, benefitId: string, decision: Exclude<ReviewStatus, "pending">, note: string | null): Promise<"ok" | "not_found" | "unchanged"> {
  const [before] = await tx.execute<{ partner_id: string; approval: ReviewStatus }>(sql`
    select partner_id, approval_status::text as approval from app.benefits where id = ${benefitId} and school_id = ${schoolId} for update`);
  if (!before) return "not_found";
  if (before.approval === decision) return "unchanged";
  const updated = await tx.execute(sql`
    update app.benefits set approval_status = ${decision}::app.review_status, review_note = ${note} where id = ${benefitId} and school_id = ${schoolId} returning id`);
  if (updated.length === 0) return "not_found";
  await audit(tx, "benefit.review", benefitId, before.partner_id, schoolId, { approval: before.approval }, { approval: decision, note });
  return "ok";
}
