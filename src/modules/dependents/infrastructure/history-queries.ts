import "server-only";
import { sql } from "drizzle-orm";
import type { ClientKind } from "@/shared/domain/client-terms";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import { historyActorLabel, historyActorOf, historyEventOf, type DependentActorRole, type DependentHistoryEvent } from "../domain/notices";
import { HISTORY_PAGE_SIZE, SLOT_LIMIT_MONTHS_DEFAULT, SLOT_WAIT_DAYS_DEFAULT, type SlotRules } from "../domain/slot-request";

/**
 * D160 — the institution's history of dependents, read from the audit rows as the viewer's session: RLS lets the
 * staff of a school read its `dependent.*` and `dependent_slot.*` rows (and nothing else of the audit). ONE
 * statement per page; names come from a join, never one query per row.
 */

const ACTIONS = [
  "dependent.requested", "dependent.approved", "dependent.rejected", "dependent.removed", "dependent.suspended", "dependent.reactivated",
  "dependent_slot.requested", "dependent_slot.decided",
];

export interface DependentHistoryRow {
  id: string;
  at: string;
  event: DependentHistoryEvent;
  dependentFirstName: string | null;
  holderName: string | null;
  actorRole: DependentActorRole;
  /** Titular · Coordenação (RH) · Plataforma · Sistema. */
  actorLabel: string;
  reason: string | null;
}

export interface DependentHistoryPage {
  rows: DependentHistoryRow[];
  page: number;
  hasMore: boolean;
}

type Row = {
  id: string; at: string; action: string; decision: string | null; by: string | null; actor_is_holder: boolean; has_actor: boolean;
  dependent_first_name: string | null; holder_name: string | null; reason: string | null;
};

/** Newest first, 20 per page (`page` starts at 1). */
export async function listDependentHistory(viewer: SessionIdentity, schoolId: string, kind: ClientKind | null, page = 1): Promise<DependentHistoryPage> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<Row>(sql`
      select a.id, a.created_at::text as at, a.action, a.after->>'decision' as decision, a.after->>'by' as by,
             coalesce(a.actor_account_id = h.account_id, false) as actor_is_holder, (a.actor_account_id is not null) as has_actor,
             split_part(d.full_name, ' ', 1) as dependent_first_name, h.full_name as holder_name, a.justification as reason
        from app.audit_logs a
        left join app.members d on d.id = (a.after->>'member_id')::uuid and d.school_id = a.school_id
        left join app.members h on h.id = (a.after->>'holder_member_id')::uuid and h.school_id = a.school_id
       where a.school_id = ${schoolId} and a.action in (${sql.join(ACTIONS.map((x) => sql`${x}`), sql`, `)})
       order by a.created_at desc, a.seq desc
       limit ${HISTORY_PAGE_SIZE + 1} offset ${(page - 1) * HISTORY_PAGE_SIZE}`),
    { readOnly: true },
  );
  const shown = rows.slice(0, HISTORY_PAGE_SIZE).flatMap((r): DependentHistoryRow[] => {
    const event = historyEventOf(r.action, r.decision);
    if (!event) return [];
    const actorRole = historyActorOf(r.by, r.actor_is_holder, r.has_actor);
    return [{
      id: r.id, at: r.at, event, dependentFirstName: r.dependent_first_name, holderName: r.holder_name,
      actorRole, actorLabel: historyActorLabel(actorRole, kind), reason: r.reason,
    }];
  });
  return { rows: shown, page, hasMore: rows.length > HISTORY_PAGE_SIZE };
}

export interface PendingSlotRelease {
  requestId: string;
  slotIndex: number;
  holderName: string;
  removedFirstName: string | null;
  reason: string;
  requestedAt: string;
  /** End of the lock the request is about (school day). */
  lockedUntil: string;
}

/** The pending requests to free a slot of THIS school, oldest first (RLS: staff of the school; the explicit id is the ownership check on top). */
export async function listPendingSlotReleases(viewer: SessionIdentity, schoolId: string): Promise<PendingSlotRelease[]> {
  const rows = await withUserTransaction(viewer, (tx) =>
    tx.execute<{ id: string; slot_index: number; holder_name: string; removed_first_name: string | null; reason: string; requested_at: string; locked_until: string }>(sql`
      select r.id, s.slot_index, h.full_name as holder_name, split_part(d.full_name, ' ', 1) as removed_first_name, r.reason,
             r.created_at::text as requested_at, (r.lock_until at time zone sc.time_zone)::date::text as locked_until
        from app.dependent_slot_requests r
        join app.dependent_slots s on s.id = r.slot_id and s.school_id = r.school_id
        join app.members h on h.id = r.holder_member_id and h.school_id = r.school_id
        join app.schools sc on sc.id = r.school_id
        left join app.members d on d.id = r.removed_member_id and d.school_id = r.school_id
       where r.school_id = ${schoolId} and r.status = 'pending'
       order by r.created_at`),
    { readOnly: true },
  );
  return rows.map((r) => ({
    requestId: r.id, slotIndex: r.slot_index, holderName: r.holder_name, removedFirstName: r.removed_first_name, reason: r.reason,
    requestedAt: r.requested_at, lockedUntil: r.locked_until,
  }));
}

/** The rules of the request form for this school (the form on the dependents page and in the admin); defaults when the row is missing. */
export async function slotRulesOf(viewer: SessionIdentity, schoolId: string): Promise<SlotRules> {
  const [row] = await withUserTransaction(viewer, (tx) =>
    tx.execute<{ enabled: boolean; wait_days: number; limit_months: number }>(sql`
      select dependent_slot_requests_enabled as enabled, dependent_slot_wait_days::int as wait_days, dependent_slot_limit_months::int as limit_months
        from app.school_settings where school_id = ${schoolId}`),
    { readOnly: true },
  );
  return row ? { enabled: row.enabled, waitDays: row.wait_days, limitMonths: row.limit_months } : { enabled: false, waitDays: SLOT_WAIT_DAYS_DEFAULT, limitMonths: SLOT_LIMIT_MONTHS_DEFAULT };
}
