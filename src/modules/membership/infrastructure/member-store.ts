import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { MembershipActor, MembershipStore } from "../application/ports";
import { insertMemberSql, membershipErrorOf, revealCpfSql, revealEmailSql, setMemberStatusSql } from "./member-sql";

const identity = (actor: MembershipActor) => ({ accountId: actor.accountId, requestIp: actor.requestIp ?? undefined });

/** Every membership write runs as the staff member's own session — no privileged connection. */
export const memberStore: MembershipStore = {
  async schoolToday(schoolId, actor) {
    const [row] = await withUserTransaction(identity(actor), (tx) =>
      tx.execute<{ today: string }>(sql`
        select to_char((now() at time zone time_zone)::date, 'YYYY-MM-DD') as today
          from app.schools where id = ${schoolId} and id in (select app.managed_school_ids())`),
    );
    return row?.today ?? null;
  },

  async holderByCpf(schoolId, cpfDigest, actor) {
    const [row] = await withUserTransaction(identity(actor), (tx) =>
      tx.execute<{ kind: "student" | "employee" | "dependent" }>(sql`
        select kind from app.members where school_id = ${schoolId} and cpf_digest = ${cpfDigest}`),
    );
    return row ?? null;
  },

  async insertMember(schoolId, input, cpf, actor) {
    try {
      return await withUserTransaction(identity(actor), (tx) => insertMemberSql(executorOf(tx), schoolId, input, cpf));
    } catch (error) {
      const outcome = membershipErrorOf(error);
      if (outcome) return outcome;
      throw error;
    }
  },

  async revealCpf(schoolId, memberId, actor) {
    return withUserTransaction(identity(actor), (tx) => revealCpfSql(executorOf(tx), schoolId, memberId));
  },

  async revealEmail(schoolId, memberId, actor) {
    return withUserTransaction(identity(actor), (tx) => revealEmailSql(executorOf(tx), schoolId, memberId));
  },

  async setStatus(schoolId, memberId, status, reason, actor) {
    try {
      return await withUserTransaction(identity(actor), (tx) => setMemberStatusSql(executorOf(tx), schoolId, memberId, status, reason));
    } catch (error) {
      if (membershipErrorOf(error) === "member_limit") return "member_limit";
      throw error;
    }
  },
};
