import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { ApproveOutcome, DependentStore, HolderActor, InviteOutcome, RequestOutcome, SlotRequestStore } from "../application/ports";
import type { SlotRequestEligibility } from "../domain/slot-request";
import { approveDependentSql, inviteContactSql, inviteDependentSql, pendingContactSql, reactivateDependentSql, rejectDependentSql, removeDependentSql } from "./decision-sql";
import { requestDependentSql } from "./dependent-sql";
import { decideSlotReleaseSql, eligibilityOf, requestSlotReleaseSql, setSlotRulesSql, slotFactsSql } from "./slot-request-sql";

function emailTaken(error: unknown): boolean {
  const e = ((error as { cause?: unknown })?.cause ?? error) as { code?: string; constraint_name?: string };
  return e.code === "23505" && e.constraint_name === "members_school_email_key";
}

/**
 * A dependent card, its link and its slots are written by no session (the holder has no right over the
 * school's rows), so these steps run on the privileged connection. The use case already checked the
 * actor and the budget; every statement is scoped to the actor's card or school (see dependent-sql.ts
 * and decision-sql.ts) and the actor is recorded as the audit author. Reads run as the actor's session.
 */

type Who = { accountId: string; requestIp: string | null };
const context = (actor: Who, purpose: string) => ({ actorAccountId: actor.accountId, requestIp: actor.requestIp ?? undefined, purpose });
const identity = (actor: Who) => ({ accountId: actor.accountId, requestIp: actor.requestIp ?? undefined });

/** A unique violation of a concurrent request that raced the pre-checks: the constraint tells which. */
function conflictOf(error: unknown): RequestOutcome | null {
  const e = ((error as { cause?: unknown })?.cause ?? error) as { code?: string; constraint_name?: string };
  if (e.code !== "23505") return null;
  if (e.constraint_name === "members_school_email_key") return { kind: "email_taken" };
  if (e.constraint_name === "members_school_cpf_key") return { kind: "cpf_dependent" };
  return null;
}

export const privilegedDependentStore: DependentStore = {
  async schoolContext(holder) {
    const [row] = await withUserTransaction(identity(holder), (tx) =>
      tx.execute<{ today: string; enabled: boolean }>(sql`
        select (now() at time zone s.time_zone)::date::text as today, coalesce(st.dependents_enabled, false) as enabled
          from app.members m
          join app.schools s on s.id = m.school_id
          left join app.school_settings st on st.school_id = m.school_id
         where m.id = ${holder.memberId} and m.school_id = ${holder.schoolId} and m.account_id = ${holder.accountId}
           and m.kind in ('student', 'employee') and m.status = 'active'`),
    );
    return row ?? null;
  },

  async request(holder, draft, cpf) {
    try {
      return await withSystemTransaction(context(holder, "dependent: request"), (tx) => requestDependentSql(executorOf(tx), holder, draft, cpf));
    } catch (error) {
      const conflict = conflictOf(error);
      if (conflict) return conflict;
      throw error;
    }
  },

  contact: (staff, memberId) => withUserTransaction(identity(staff), (tx) => pendingContactSql(executorOf(tx), staff.schoolId, memberId)),
  inviteContact: (staff, memberId) => withUserTransaction(identity(staff), (tx) => inviteContactSql(executorOf(tx), staff.schoolId, memberId)),
  reactivate: (staff, memberId) => withSystemTransaction(context(staff, "dependent: reactivate"), (tx) => reactivateDependentSql(executorOf(tx), staff, memberId)),
  async invite(staff, memberId, email, login) {
    try {
      return await withSystemTransaction(context(staff, "dependent: invite"), (tx) => inviteDependentSql(executorOf(tx), staff, memberId, email, login));
    } catch (error) {
      if (emailTaken(error)) return "email_taken" satisfies InviteOutcome;
      throw error;
    }
  },
  async approve(staff, memberId, login) {
    try {
      return await withSystemTransaction(context(staff, "dependent: approve"), (tx) => approveDependentSql(executorOf(tx), staff, memberId, login));
    } catch (error) {
      // The adult's e-mail went to another card of the school after the request.
      if (emailTaken(error)) return "email_taken" satisfies ApproveOutcome;
      throw error;
    }
  },
  reject: (staff, memberId, reason) => withSystemTransaction(context(staff, "dependent: reject"), (tx) => rejectDependentSql(executorOf(tx), staff, memberId, reason)),
  remove: (by, memberId, reason) =>
    withSystemTransaction(context(by.by === "holder" ? by.holder : by.staff, `dependent: remove (${by.by})`), (tx) => removeDependentSql(executorOf(tx), by, memberId, reason)),
};

const uniqueViolation = (error: unknown) => (((error as { cause?: unknown })?.cause ?? error) as { code?: string }).code === "23505";

/** D160 — slot release requests. The request and the decision write rows no session may write; the switch runs as the decider's session. */
export const privilegedSlotRequestStore: SlotRequestStore = {
  async request(holder, slotIndex, reason) {
    try {
      return await withSystemTransaction(context(holder, "dependent: slot request"), (tx) => requestSlotReleaseSql(executorOf(tx), holder, slotIndex, reason));
    } catch (error) {
      // The backstop of the holder lock: a concurrent request got in first (one pending per holder).
      if (uniqueViolation(error)) return { kind: "request_pending" };
      throw error;
    }
  },
  decide: (decider, requestId, decision, reason) =>
    withSystemTransaction(context(decider, "dependent: slot decision"), (tx) => decideSlotReleaseSql(executorOf(tx), decider, requestId, decision, reason)),
  setRules: (decider, rules, reason) => withUserTransaction(identity(decider), (tx) => setSlotRulesSql(executorOf(tx), decider, rules, reason)),
};

export interface OwnSlotRelease {
  slotIndex: number;
  /** End of the running lock (ISO, UTC), null when the slot is not locked. */
  lockedUntil: string | null;
  /** Whether the form may be offered for this slot, and why not. */
  eligibility: SlotRequestEligibility;
  /** The newest request made for the running lock, if any (a refusal may be followed by a new request). */
  request: { status: "pending" | "approved" | "rejected"; reason: string; decisionReason: string | null; createdAt: string } | null;
}

/**
 * D160 — the holder's locked slots with the request state, for `/carteirinha/dependentes`. Read on the privileged
 * connection because the time of a removal lives on removed links, which the holder's session no longer reads;
 * every statement is scoped to the holder's own active card (account, card and school from the session).
 */
export async function listOwnSlotReleases(actor: HolderActor): Promise<OwnSlotRelease[]> {
  if (!actor.memberId || !actor.schoolId) return [];
  const holder = { ...actor, memberId: actor.memberId, schoolId: actor.schoolId };
  return withSystemTransaction(context(holder, "dependent: slot view"), async (tx) => {
    const db = executorOf(tx);
    const [facts, requests] = await Promise.all([
      slotFactsSql(db, holder, null, false),
      db.execute<{ slot_id: string; status: "pending" | "approved" | "rejected"; reason: string; decision_reason: string | null; created_at: string; current: boolean }>(sql`
        select r.slot_id, r.status, r.reason, r.decision_reason, r.created_at::text as created_at, (r.lock_until = s.cpf_locked_until) as current
          from app.dependent_slot_requests r
          join app.dependent_slots s on s.id = r.slot_id
         where r.holder_member_id = ${holder.memberId} and r.school_id = ${holder.schoolId}
           and exists (select 1 from app.members h where h.id = r.holder_member_id and h.account_id = ${holder.accountId})
         order by r.created_at`),
    ]);
    // Oldest first, so the newest request of a lock wins.
    const current = new Map(requests.filter((r) => r.current).map((r) => [r.slot_id, r]));
    return facts
      .filter((f) => f.locked_until !== null && !f.live)
      .map((f) => {
        const r = current.get(f.slot_id);
        return {
          slotIndex: f.slot_index, lockedUntil: f.locked_until, eligibility: eligibilityOf(f),
          request: r ? { status: r.status, reason: r.reason, decisionReason: r.decision_reason, createdAt: r.created_at } : null,
        };
      });
  });
}
