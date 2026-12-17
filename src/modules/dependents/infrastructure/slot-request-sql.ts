import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { ScopedDecider, ScopedHolder, SlotDecisionOutcome, SlotRequestOutcome, SlotSwitchOutcome } from "../application/ports";
import { slotDecisionNotice } from "../domain/notices";
import { SLOT_LIMIT_MONTHS_DEFAULT, SLOT_WAIT_DAYS_DEFAULT, slotRequestEligibility, type SlotLockFacts, type SlotRequestEligibility, type SlotRules } from "../domain/slot-request";
import { json } from "./dependent-sql";

/**
 * D160/D180 — requests to free a slot still locked after a removal, inside the caller's transaction. Every statement
 * is scoped to the holder's own card or to the decider's school. The end of the lock is compared and copied in
 * SQL only (a timestamp read back into JS loses its microseconds).
 */

const ISO = sql.raw(`'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`);

type FactsRow = {
  slot_id: string; slot_index: number; switch_on: boolean; wait_days: number; live: boolean; locked_until: string | null; removed_at: string | null;
  removed_member_id: string | null; request_pending: boolean; refused_at: string | null; limit_until: string | null; now: string;
};

/**
 * The facts of the holder's slots (one row per slot, `slotIndex` = one slot), optionally locked for the request.
 * The end of the limit (last approved release + M months) is computed here, in SQL, and only when it still runs.
 */
export async function slotFactsSql(tx: SqlExecutor, holder: ScopedHolder, slotIndex: number | null, lock: boolean): Promise<FactsRow[]> {
  return tx.execute<FactsRow>(sql`
    select s.id as slot_id, s.slot_index, coalesce(st.dependent_slot_requests_enabled, false) as switch_on,
           coalesce(st.dependent_slot_wait_days, ${SLOT_WAIT_DAYS_DEFAULT})::int as wait_days,
           exists (select 1 from app.dependent_links l where l.slot_id = s.id and l.status in ('pending', 'approved')) as live,
           case when s.cpf_locked_until > now() then to_char(s.cpf_locked_until at time zone 'UTC', ${ISO}) end as locked_until,
           (select to_char(max(l.updated_at) at time zone 'UTC', ${ISO}) from app.dependent_links l where l.slot_id = s.id and l.status = 'removed') as removed_at,
           (select l.member_id from app.dependent_links l where l.slot_id = s.id and l.status = 'removed' order by l.updated_at desc limit 1) as removed_member_id,
           exists (select 1 from app.dependent_slot_requests r where r.holder_member_id = h.id and r.status = 'pending') as request_pending,
           (select to_char(max(r.decided_at) at time zone 'UTC', ${ISO}) from app.dependent_slot_requests r
             where r.slot_id = s.id and r.lock_until = s.cpf_locked_until and r.status = 'rejected') as refused_at,
           (select to_char(u.until at time zone 'UTC', ${ISO}) from (
              select max(r.decided_at) + make_interval(months => coalesce(st.dependent_slot_limit_months, ${SLOT_LIMIT_MONTHS_DEFAULT})::int) as until
                from app.dependent_slot_requests r where r.holder_member_id = h.id and r.status = 'approved') u
             where u.until > now()) as limit_until,
           to_char(now() at time zone 'UTC', ${ISO}) as now
      from app.members h
      join app.dependent_slots s on s.holder_member_id = h.id and s.school_id = h.school_id
      left join app.school_settings st on st.school_id = h.school_id
     where h.id = ${holder.memberId} and h.school_id = ${holder.schoolId} and h.account_id = ${holder.accountId}
       and h.kind in ('student', 'employee') and h.status = 'active'
       ${slotIndex === null ? sql`` : sql`and s.slot_index = ${slotIndex}`}
     order by s.slot_index
       ${lock ? sql`for update of s` : sql``}`);
}

export const eligibilityOf = (row: FactsRow): SlotRequestEligibility => {
  const facts: SlotLockFacts = {
    switchOn: row.switch_on, waitDays: row.wait_days, live: row.live, lockedUntil: row.locked_until, removedAt: row.removed_at,
    requestPending: row.request_pending, refusedAt: row.refused_at, limitUntil: row.limit_until,
  };
  return slotRequestEligibility(facts, row.now);
};

export async function requestSlotReleaseSql(tx: SqlExecutor, holder: ScopedHolder, slotIndex: number, reason: string): Promise<SlotRequestOutcome> {
  // The holder's card is locked first: two tabs on two slots wait here, and the second reads the first one's request.
  const [owner] = await tx.execute(sql`select 1 from app.members where id = ${holder.memberId} and school_id = ${holder.schoolId} for no key update`);
  if (!owner) return { kind: "not_found" };
  const [row] = await slotFactsSql(tx, holder, slotIndex, true);
  if (!row) return { kind: "not_found" };
  const verdict = eligibilityOf(row);
  if (verdict.kind !== "eligible") return verdict;

  const [created] = await tx.execute<{ id: string }>(sql`
    insert into app.dependent_slot_requests (school_id, slot_id, holder_member_id, removed_member_id, lock_until, reason, requested_by)
    select s.school_id, s.id, s.holder_member_id, ${row.removed_member_id}::uuid, s.cpf_locked_until, ${reason}, ${holder.accountId}::uuid
      from app.dependent_slots s where s.id = ${row.slot_id}
    returning id`);
  const requestId = created!.id;
  await tx.execute(sql`select app.write_audit('dependent_slot.requested', 'dependent_slot', ${requestId}::uuid, ${holder.schoolId}::uuid, null, null,
    ${json({ request_id: requestId, slot_id: row.slot_id, slot_index: row.slot_index, member_id: row.removed_member_id, holder_member_id: holder.memberId, by: "holder" })}, ${reason})`);
  // D160 (owner): the coordination/RH is told in the bell; no name in the notice, the list shows who asked.
  await tx.execute(sql`insert into app.notifications (account_id, school_id, kind, title, body, deep_link)
    select distinct ra.account_id, ${holder.schoolId}::uuid, 'dependent_slot_requested'::app.notification_kind, 'Pedido para liberar vaga de dependente',
           ${`Um titular pediu para liberar a vaga ${row.slot_index} de dependente. Veja o motivo e decida em Dependentes, na aba Pedidos de vaga.`},
           '/instituicao/dependentes?tab=vagas'
      from app.role_assignments ra join app.accounts a on a.id = ra.account_id and a.status = 'active'
     where ra.role = 'school_admin' and ra.status = 'active' and ra.school_id = ${holder.schoolId}`);
  return { kind: "created", requestId };
}

type RequestRow = {
  slot_id: string; slot_index: number; holder_member_id: string; removed_member_id: string; status: string; own: boolean;
  holder_account_id: string | null; client_kind: string; locked_until_day: string; limit_used: boolean;
};

export async function decideSlotReleaseSql(
  tx: SqlExecutor, decider: ScopedDecider, requestId: string, decision: "approve" | "reject", reason: string | null,
): Promise<SlotDecisionOutcome> {
  const [row] = await tx.execute<RequestRow>(sql`
    select r.slot_id, s.slot_index, r.holder_member_id, r.removed_member_id, r.status,
           (r.holder_member_id in (select app.my_household_member_ids())) as own,
           h.account_id as holder_account_id, sc.kind::text as client_kind, (r.lock_until at time zone sc.time_zone)::date::text as locked_until_day,
           exists (select 1 from app.dependent_slot_requests a
                    where a.holder_member_id = r.holder_member_id and a.status = 'approved' and a.id <> r.id
                      and a.decided_at + make_interval(months => coalesce(st.dependent_slot_limit_months, ${SLOT_LIMIT_MONTHS_DEFAULT})::int) > now()) as limit_used
      from app.dependent_slot_requests r
      join app.dependent_slots s on s.id = r.slot_id and s.school_id = r.school_id
      join app.members h on h.id = r.holder_member_id and h.school_id = r.school_id
      join app.schools sc on sc.id = r.school_id
      left join app.school_settings st on st.school_id = r.school_id
     where r.id = ${requestId} and r.school_id = ${decider.schoolId}
     for update of r, s`);
  if (!row) return "not_found";
  if (row.status !== "pending") return "already_decided";
  if (row.own) return "own_household";
  // Only a settings change or a race can get here: the holder already had a release inside the limit.
  if (decision === "approve" && row.limit_used) return "limit_reached";

  await tx.execute(sql`update app.dependent_slot_requests
    set status = ${decision === "approve" ? "approved" : "rejected"}, decision_reason = ${reason}, decided_by = ${decider.accountId}::uuid, decided_at = now()
    where id = ${requestId} and school_id = ${decider.schoolId}`);
  if (decision === "approve") {
    // Only the lock the request was made for: a lock that already ended or changed stays as it is.
    await tx.execute(sql`update app.dependent_slots s set cpf_locked_until = null
      from app.dependent_slot_requests r where r.id = ${requestId} and s.id = r.slot_id and s.cpf_locked_until = r.lock_until`);
  }
  await tx.execute(sql`select app.write_audit('dependent_slot.decided', 'dependent_slot', ${requestId}::uuid, ${decider.schoolId}::uuid, null, null,
    ${json({ request_id: requestId, slot_id: row.slot_id, slot_index: row.slot_index, member_id: row.removed_member_id, holder_member_id: row.holder_member_id, decision, by: decider.by })},
    ${reason})`);
  if (row.holder_account_id) {
    const notice = slotDecisionNotice(decision, decider.by, row.client_kind === "company" ? "company" : "school", row.slot_index, reason, row.locked_until_day);
    await tx.execute(sql`insert into app.notifications (account_id, school_id, kind, title, body, deep_link)
      values (${row.holder_account_id}::uuid, ${decider.schoolId}::uuid, 'dependent_slot_decided', left(${notice.title}, 120), left(${notice.body}, 500), ${notice.link})`);
  }
  return "ok";
}

/**
 * The three rules, as the decider's own session: RLS (`school_settings_update`) and the column grants stand under it.
 * The super admin's change is a support edit (`support.school_update` with the reason, in the "Alterações" card, only
 * the fields that changed); the institution's admin's is `dependent_slot.switch` (before and after of the three).
 */
export async function setSlotRulesSql(tx: SqlExecutor, decider: ScopedDecider, rules: SlotRules, reason: string | null): Promise<SlotSwitchOutcome> {
  const [row] = await tx.execute<{ enabled: boolean; wait_days: number; limit_months: number }>(sql`
    select dependent_slot_requests_enabled as enabled, dependent_slot_wait_days::int as wait_days, dependent_slot_limit_months::int as limit_months
      from app.school_settings where school_id = ${decider.schoolId}::uuid for update`);
  if (!row) return "not_found";
  if (row.enabled === rules.enabled && row.wait_days === rules.waitDays && row.limit_months === rules.limitMonths) return "unchanged";
  await tx.execute(sql`update app.school_settings
    set dependent_slot_requests_enabled = ${rules.enabled}, dependent_slot_wait_days = ${rules.waitDays}, dependent_slot_limit_months = ${rules.limitMonths}
    where school_id = ${decider.schoolId}::uuid`);
  if (decider.by === "platform") {
    const before: Record<string, string> = {};
    const after: Record<string, string> = {};
    if (row.enabled !== rules.enabled) { before.dependent_slot_requests_enabled = String(row.enabled); after.dependent_slot_requests_enabled = String(rules.enabled); }
    if (row.wait_days !== rules.waitDays) { before.dependent_slot_wait_days = String(row.wait_days); after.dependent_slot_wait_days = String(rules.waitDays); }
    if (row.limit_months !== rules.limitMonths) { before.dependent_slot_limit_months = String(row.limit_months); after.dependent_slot_limit_months = String(rules.limitMonths); }
    await tx.execute(sql`select app.write_audit('support.school_update', 'school', ${decider.schoolId}::uuid, ${decider.schoolId}::uuid, null,
      ${json(before)}, ${json(after)}, ${reason})`);
  } else {
    await tx.execute(sql`select app.write_audit('dependent_slot.switch', 'school', ${decider.schoolId}::uuid, ${decider.schoolId}::uuid, null,
      ${json({ enabled: row.enabled, wait_days: row.wait_days, limit_months: row.limit_months })},
      ${json({ enabled: rules.enabled, wait_days: rules.waitDays, limit_months: rules.limitMonths, by: "institution" })}, null)`);
  }
  return "ok";
}
