import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ClaimActor } from "@/modules/guardianship/application/guardian-request-ports";
import type { ScopedActor } from "@/modules/guardianship/application/ports";
import type { ClaimGuardianInput } from "@/modules/guardianship/domain/guardian-request";
import { approveGuardianRequestSql, cancelGuardianRequestSql, rejectGuardianRequestSql, submitGuardianRequestSql } from "@/modules/guardianship/infrastructure/guardian-request-sql";
import { schoolQueuesSql } from "@/modules/membership/infrastructure/pending-work";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, attempt, CHECK_VIOLATION, expectPgError, PERMISSION_DENIED, RAISED, sql, UNIQUE_VIOLATION, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createSchool } from "../support/fixtures";

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

const dialect = new PgDialect();
const executorFor = (tx: Tx): SqlExecutor => ({
  async execute<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
    const compiled = dialect.sqlToQuery(query);
    return (await tx.unsafe(compiled.sql, compiled.params as never[])) as unknown as T[];
  },
});

/** The privileged connection as the app opens it: owner role, the actor in the JWT sub claim (audit author, household check). */
async function asSystem<T>(tx: Tx, accountId: string, work: (sp: Tx) => Promise<T>): Promise<T> {
  return tx.savepoint(async (sp) => {
    await sp`select set_config('request.jwt.claim.sub', ${accountId}, true)`;
    const result = await work(sp as unknown as Tx);
    await sp`select set_config('request.jwt.claim.sub', '', true)`;
    return result;
  }) as Promise<T>;
}

async function world(tx: Tx) {
  const [staffA, staffB, r1, r2, r3, other] = users as [string, string, string, string, string, string];
  const schoolA = await createSchool(tx);
  const schoolB = await createSchool(tx);
  for (const id of [staffA, staffB, r1, r2, r3, other]) await createAccount(tx, id);
  await assignRole(tx, staffA, "school_staff", { schoolId: schoolA });
  await assignRole(tx, staffB, "school_staff", { schoolId: schoolB });
  const ward = await createMember(tx, schoolA);
  await tx`update app.members set birth_date = '2014-03-10' where id = ${ward.id}`;
  const actorA: ScopedActor = { accountId: staffA, requestIp: null, schoolId: schoolA };
  const actorB: ScopedActor = { accountId: staffB, requestIp: null, schoolId: schoolB };
  const claim = (accountId: string): ClaimActor => ({ accountId, requestIp: null });
  return { staffA, staffB, r1, r2, r3, other, schoolA, schoolB, ward, actorA, actorB, claim };
}
type World = Awaited<ReturnType<typeof world>>;

const asCode = (code: string) => code as ClaimGuardianInput["code"];
const input = (w: World, over: Partial<ClaimGuardianInput> = {}): ClaimGuardianInput => ({ code: asCode(w.ward.member_code), birthDate: "2014-03-10", relationship: "mother", ...over });
const submit = (tx: Tx, w: World, accountId: string, over: Partial<ClaimGuardianInput> = {}) =>
  asSystem(tx, accountId, (sp) => submitGuardianRequestSql(executorFor(sp), w.claim(accountId), input(w, over)));
const requests = (tx: Tx) => tx<{ id: string; status: string; requester_account_id: string }[]>`select id, status, requester_account_id from app.guardian_requests order by created_at`;
const decide = <T>(tx: Tx, accountId: string, work: (e: SqlExecutor) => Promise<T>) => asSystem(tx, accountId, (sp) => work(executorFor(sp)));
const approve = (tx: Tx, accountId: string, actor: ScopedActor, id: string) => decide(tx, accountId, (e) => approveGuardianRequestSql(e, actor, id));
const REASON = "Os dados não conferem com a matrícula.";

/** A live link made by the school (any account), to fill the places of the student. */
const link = (tx: Tx, w: World, accountId: string) =>
  tx`insert into app.guardianships (school_id, member_id, guardian_account_id, guardian_name, relationship, status, activated_at)
     values (${w.schoolA}, ${w.ward.id}, ${accountId}, 'Responsável', 'other', 'active', now())`;

describe("submitting a request (D136)", () => {
  it("a matching code and birth date creates ONE pending request with snapshots, audited without personal data", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await submit(tx, w, w.r1);
      await submit(tx, w, w.r1); // the same pending ask again changes nothing
      const rows = await tx`select status, school_id, member_id, requester_name, requester_email_masked, relationship from app.guardian_requests`;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ status: "pending", school_id: w.schoolA, member_id: w.ward.id, relationship: "mother" });
      expect(rows[0]!.requester_email_masked).toMatch(/^.{1,2}\*\*\*@/);
      const audits = await tx`select action, actor_account_id, school_id, after from app.audit_logs where entity = 'guardian_request'`;
      expect(audits).toHaveLength(1);
      // The requester is outside the school: the school goes in the payload, not the column (write_audit scope).
      expect(audits[0]).toMatchObject({ action: "guardian_request.created", actor_account_id: w.r1, school_id: null, after: { school_id: w.schoolA } });
      const dump = JSON.stringify(audits);
      expect(dump).toContain(w.ward.id);
      expect(dump).not.toContain(String(rows[0]!.requester_name));
      expect(dump).not.toContain("@");
    }));

  it("anything that does not match or does not qualify creates nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await submit(tx, w, w.r1, { birthDate: "2014-03-11" });
      await submit(tx, w, w.r1, { code: asCode("ZZZ-22222") });

      const employee = await createMember(tx, w.schoolA, { kind: "employee" });
      await tx`update app.members set birth_date = '2014-03-10' where id = ${employee.id}`;
      await submit(tx, w, w.r1, { code: asCode(employee.member_code) });

      const adult = await createMember(tx, w.schoolA);
      await submit(tx, w, w.r1, { code: asCode(adult.member_code), birthDate: "2005-05-05" });

      const closed = await createMember(tx, w.schoolA, { status: "cancelled" });
      await tx`update app.members set birth_date = '2014-03-10' where id = ${closed.id}`;
      await submit(tx, w, w.r1, { code: asCode(closed.member_code) });

      const own = await createMember(tx, w.schoolA, { accountId: w.r2 });
      await tx`update app.members set birth_date = '2014-03-10' where id = ${own.id}`;
      await submit(tx, w, w.r2, { code: asCode(own.member_code) });

      await link(tx, w, w.r3);
      await submit(tx, w, w.r3); // already a live guardian
      expect(await requests(tx)).toEqual([]);
      expect(await tx`select 1 from app.audit_logs where entity = 'guardian_request'`).toHaveLength(0);
    }));

  it("a student with 2 live links takes no request; a suspended student does", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await link(tx, w, w.r2);
      await link(tx, w, w.r3);
      await submit(tx, w, w.r1);
      expect(await requests(tx)).toEqual([]);
      await tx`update app.guardianships set status = 'revoked', revoked_at = now(), revoke_reason = 'fim' where guardian_account_id = ${w.r3}`;
      await tx`update app.members set status = 'suspended' where id = ${w.ward.id}`;
      await submit(tx, w, w.r1);
      expect(await requests(tx)).toHaveLength(1);
    }));
});

describe("who reads and writes requests (RLS) and what the table holds", () => {
  it("the requester and the school staff read; another school, another account and every session write are refused", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await submit(tx, w, w.r1);
      expect(await asUser(tx, w.r1, (sp) => sp`select id from app.guardian_requests`)).toHaveLength(1);
      expect(await asUser(tx, w.staffA, (sp) => sp`select id from app.guardian_requests`)).toHaveLength(1);
      expect(await asUser(tx, w.staffB, (sp) => sp`select id from app.guardian_requests`)).toHaveLength(0);
      expect(await asUser(tx, w.r2, (sp) => sp`select id from app.guardian_requests`)).toHaveLength(0);
      await expectPgError(
        asUser(tx, w.r2, (sp) => sp`insert into app.guardian_requests (school_id, member_id, requester_account_id, requester_name, requester_email_masked, relationship)
          values (${w.schoolA}, ${w.ward.id}, ${w.r2}, 'Eu', 'eu***@x.co', 'mother')`),
        PERMISSION_DENIED,
      );
      await expectPgError(asUser(tx, w.r1, (sp) => sp`update app.guardian_requests set status = 'approved'`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, w.staffA, (sp) => sp`update app.guardian_requests set status = 'approved'`), PERMISSION_DENIED);
    }));

  it("one pending request per student and account, a refusal needs its reason, a decided request is final", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const insert = (q: Tx, status: string) => q`insert into app.guardian_requests (school_id, member_id, requester_account_id, requester_name, requester_email_masked, relationship, status, decided_at)
        values (${w.schoolA}, ${w.ward.id}, ${w.r1}, 'Ana Souza', 'an***@x.co', 'mother', ${status}, ${status === "pending" ? null : new Date()})`;
      await insert(tx, "pending");
      await expectPgError(attempt(tx, (sp) => insert(sp, "pending")), UNIQUE_VIOLATION);
      await expectPgError(attempt(tx, (sp) => insert(sp, "rejected")), CHECK_VIOLATION);
      const [row] = await tx<{ id: string }[]>`select id from app.guardian_requests`;
      await expectPgError(attempt(tx, (sp) => sp`update app.guardian_requests set status = 'rejected', decided_at = now(), decision_reason = 'curto' where id = ${row!.id}`), CHECK_VIOLATION);
      await tx`update app.guardian_requests set status = 'rejected', decided_at = now(), decision_reason = ${REASON} where id = ${row!.id}`;
      await expectPgError(attempt(tx, (sp) => sp`update app.guardian_requests set status = 'approved', decision_reason = null where id = ${row!.id}`), RAISED, /final/);
    }));
});

describe("approving (D136)", () => {
  it("creates the ACTIVE link, marks the request, audits ids only and queues the notice", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await submit(tx, w, w.r1);
      const [req] = await requests(tx);
      expect(await approve(tx, w.staffA, w.actorA, req!.id)).toBe("ok");
      const [row] = await tx`select status, decided_by, decided_at is not null as decided from app.guardian_requests where id = ${req!.id}`;
      expect(row).toEqual({ status: "approved", decided_by: w.staffA, decided: true });
      const [g] = await tx`select status, relationship, activated_at is not null as activated, created_by from app.guardianships where member_id = ${w.ward.id} and guardian_account_id = ${w.r1}`;
      expect(g).toEqual({ status: "active", relationship: "mother", activated: true, created_by: w.staffA });
      expect(await asUser(tx, w.r1, (sp) => sp`select app.my_guarded_member_ids() as id`)).toEqual([{ id: w.ward.id }]);
      const audits = await tx`select action, after from app.audit_logs where entity in ('guardian_request', 'guardianship') and action <> 'guardian_request.created' order by seq`;
      expect(audits.map((a) => a.action)).toEqual(["guardianship.created", "guardianship.activated", "guardian_request.approved"]);
      expect(JSON.stringify(audits)).not.toContain("@");
      const notices = await tx`select payload from app.outbox where topic = 'email.notice' and payload->>'kind' = 'guardian_request_approved'`;
      expect(notices).toHaveLength(1);
      expect(notices[0]?.payload).toMatchObject({ data: { childFirstName: "Aluno", schoolName: expect.any(String) } });
      expect(await approve(tx, w.staffA, w.actorA, req!.id)).toBe("already_decided");
    }));

  it("only the school of the student: school B finds nothing and the request stays pending", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await submit(tx, w, w.r1);
      const [req] = await requests(tx);
      expect(await approve(tx, w.staffB, w.actorB, req!.id)).toBe("not_found");
      expect(await decide(tx, w.staffB, (e) => rejectGuardianRequestSql(e, w.actorB, req!.id, REASON))).toBe("not_found");
      expect((await requests(tx))[0]!.status).toBe("pending");
    }));

  it("re-checks under lock: the maximum of 2, the 18th birthday and the card, leaving the request pending", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await submit(tx, w, w.r1);
      const [req] = await requests(tx);
      await link(tx, w, w.r2);
      await link(tx, w, w.r3);
      expect(await approve(tx, w.staffA, w.actorA, req!.id)).toBe("full");
      await tx`update app.guardianships set status = 'revoked', revoked_at = now(), revoke_reason = 'fim' where guardian_account_id = ${w.r3}`;
      await tx`update app.members set birth_date = '2005-03-10' where id = ${w.ward.id}`;
      expect(await approve(tx, w.staffA, w.actorA, req!.id)).toBe("adult");
      await tx`update app.members set birth_date = '2014-03-10', status = 'cancelled' where id = ${w.ward.id}`;
      expect(await approve(tx, w.staffA, w.actorA, req!.id)).toBe("inactive_card");
      expect((await requests(tx))[0]!.status).toBe("pending");
      expect(await tx`select 1 from app.guardianships where guardian_account_id = ${w.r1}`).toHaveLength(0);
    }));

  it("D99: nobody decides a request they made or one about their own household", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      // The staff member asks as a parent.
      await submit(tx, w, w.staffA);
      const [mine] = await requests(tx);
      expect(await approve(tx, w.staffA, w.actorA, mine!.id)).toBe("own_household");
      expect(await decide(tx, w.staffA, (e) => rejectGuardianRequestSql(e, w.actorA, mine!.id, REASON))).toBe("own_household");

      // Another person asks about a student the staff member already guards: the staff member cannot decide it, a colleague can.
      await tx`update app.guardian_requests set status = 'cancelled', decided_at = now() where id = ${mine!.id}`;
      await link(tx, w, w.staffA);
      await assignRole(tx, w.other, "school_staff", { schoolId: w.schoolA }); // a colleague at the same school
      await submit(tx, w, w.r1);
      const pending = (await requests(tx)).find((r) => r.status === "pending")!;
      expect(await approve(tx, w.staffA, w.actorA, pending.id)).toBe("own_household");
      expect(await approve(tx, w.other, { ...w.actorA, accountId: w.other }, pending.id)).toBe("ok");
    }));
});

describe("refusing and cancelling (D136)", () => {
  it("a refusal stores the reason, queues a notice with it and audits without it", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await submit(tx, w, w.r1);
      const [req] = await requests(tx);
      expect(await decide(tx, w.staffA, (e) => rejectGuardianRequestSql(e, w.actorA, req!.id, REASON))).toBe("ok");
      expect(await tx`select status, decision_reason, decided_by from app.guardian_requests where id = ${req!.id}`).toEqual([{ status: "rejected", decision_reason: REASON, decided_by: w.staffA }]);
      expect(await tx`select 1 from app.guardianships where member_id = ${w.ward.id}`).toHaveLength(0);
      const notices = await tx`select payload from app.outbox where payload->>'kind' = 'guardian_request_rejected'`;
      expect(notices[0]?.payload).toMatchObject({ data: { reason: REASON } });
      const audits = await tx`select action, after, justification from app.audit_logs where action = 'guardian_request.rejected'`;
      expect(audits).toHaveLength(1);
      expect(JSON.stringify(audits)).not.toContain(REASON);
      expect(await decide(tx, w.staffA, (e) => rejectGuardianRequestSql(e, w.actorA, req!.id, REASON))).toBe("already_decided");
    }));

  it("only the requester cancels, and only while pending; a new request may follow", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await submit(tx, w, w.r1);
      const [req] = await requests(tx);
      expect(await decide(tx, w.r2, (e) => cancelGuardianRequestSql(e, w.claim(w.r2), req!.id))).toBe("not_found");
      expect(await decide(tx, w.staffA, (e) => cancelGuardianRequestSql(e, w.claim(w.staffA), req!.id))).toBe("not_found");
      expect(await decide(tx, w.r1, (e) => cancelGuardianRequestSql(e, w.claim(w.r1), req!.id))).toBe("ok");
      expect(await decide(tx, w.r1, (e) => cancelGuardianRequestSql(e, w.claim(w.r1), req!.id))).toBe("not_found");
      expect((await requests(tx))[0]!.status).toBe("cancelled");
      expect(await tx`select 1 from app.audit_logs where action = 'guardian_request.cancelled'`).toHaveLength(1);
      await submit(tx, w, w.r1);
      expect(await requests(tx)).toHaveLength(2);
    }));
});

describe("the pending-work mark of Solicitações", () => {
  it("counts pending guardian requests of the school with the corrections, not decided ones nor another school's", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await submit(tx, w, w.r1);
      await submit(tx, w, w.r2);
      const count = (schoolId: string, account: string) => asUser(tx, account, (sp) => schoolQueuesSql(executorFor(sp), schoolId));
      expect(await count(w.schoolA, w.staffA)).toMatchObject({ changeRequests: 2 });
      expect(await count(w.schoolB, w.staffB)).toMatchObject({ changeRequests: 0 });
      const [first] = await requests(tx);
      await decide(tx, w.r1, (e) => cancelGuardianRequestSql(e, w.claim(w.r1), first!.id));
      expect(await count(w.schoolA, w.staffA)).toMatchObject({ changeRequests: 1 });
    }));
});
