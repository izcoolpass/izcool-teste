import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { ApproveOutcome, DependentStore, InviteOutcome, RequestOutcome } from "../application/ports";
import { approveDependentSql, inviteContactSql, inviteDependentSql, pendingContactSql, reactivateDependentSql, rejectDependentSql, removeDependentSql } from "./decision-sql";
import { requestDependentSql } from "./dependent-sql";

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
    withSystemTransaction(context(by.by === "holder" ? by.holder : by.staff, "dependent: remove"), (tx) => removeDependentSql(executorOf(tx), by, memberId, reason)),
};
