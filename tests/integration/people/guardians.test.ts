import { randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { activateGuardianships } from "@/modules/identity/infrastructure/identity-sql";
import { addGuardianSql, resendGuardianSql, revokeGuardianSql } from "@/modules/guardianship/infrastructure/guardian-sql";
import type { AddGuardianInput } from "@/modules/guardianship/domain/guardianship";
import type { ScopedActor } from "@/modules/guardianship/application/ports";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, attempt, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createSchool } from "../support/fixtures";

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

const RAISED = "P0001";
const dialect = new PgDialect();
const executorFor = (tx: Tx): SqlExecutor => ({
  async execute<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
    const compiled = dialect.sqlToQuery(query);
    return (await tx.unsafe(compiled.sql, compiled.params as never[])) as unknown as T[];
  },
});

/** The privileged connection as the app opens it: owner role, the actor in the JWT sub claim (the audit author). */
async function asSystem<T>(tx: Tx, accountId: string, work: (sp: Tx) => Promise<T>): Promise<T> {
  return tx.savepoint(async (sp) => {
    await sp`select set_config('request.jwt.claim.sub', ${accountId}, true)`;
    const result = await work(sp as unknown as Tx);
    await sp`select set_config('request.jwt.claim.sub', '', true)`;
    return result;
  }) as Promise<T>;
}

const input = (memberId: string, over: Partial<AddGuardianInput> = {}): AddGuardianInput => ({ memberId, fullName: "Ana Souza", email: "ana@exemplo.com", relationship: "mother", ...over });

async function world(tx: Tx) {
  const [staffA, staffB, g1, g2, g3, other] = users as [string, string, string, string, string, string];
  const schoolA = await createSchool(tx);
  const schoolB = await createSchool(tx);
  for (const id of [staffA, staffB, g1, g2, g3, other]) await createAccount(tx, id);
  await assignRole(tx, staffA, "school_staff", { schoolId: schoolA });
  await assignRole(tx, staffB, "school_staff", { schoolId: schoolB });
  const ward = await createMember(tx, schoolA);
  await tx`update app.members set birth_date = '2014-03-10' where id = ${ward.id}`;
  const sibling = await createMember(tx, schoolA);
  await tx`update app.members set birth_date = '2014-03-10' where id = ${sibling.id}`;
  const actorA: ScopedActor = { accountId: staffA, requestIp: null, schoolId: schoolA };
  const actorB: ScopedActor = { accountId: staffB, requestIp: null, schoolId: schoolB };
  return { staffA, staffB, g1, g2, g3, other, schoolA, schoolB, ward, sibling, actorA, actorB };
}

type World = Awaited<ReturnType<typeof world>>;

/** Links an EXISTING active account to the ward as the school would (active at once). */
const link = (tx: Tx, w: World, accountId: string, memberId = w.ward.id, over: Partial<AddGuardianInput> = {}) =>
  asSystem(tx, w.staffA, (sp) => addGuardianSql(executorFor(sp), w.actorA, input(memberId, over), { kind: "activate", accountId }, null));

const wardsOf = (tx: Tx, accountId: string) => asUser(tx, accountId, (sp) => sp<{ id: string }[]>`select app.my_guarded_member_ids() as id`);

describe("adding a guardian (D134)", () => {
  it("an existing active account is linked at once, told by e-mail, and audited without name or e-mail", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await link(tx, w, w.g1)).toEqual({ kind: "created", status: "active" });
      const [row] = await tx`select status, relationship, activated_at is not null as activated, created_by from app.guardianships where member_id = ${w.ward.id}`;
      expect(row).toEqual({ status: "active", relationship: "mother", activated: true, created_by: w.staffA });
      const notices = await tx`select payload from app.outbox where topic = 'email.notice' and payload->>'kind' = 'guardian_linked'`;
      expect(notices).toHaveLength(1);
      expect(notices[0]?.payload).toMatchObject({ data: { schoolName: expect.any(String) } });
      const audits = await tx`select action, actor_account_id, school_id, before, after from app.audit_logs where entity = 'guardianship' order by seq`;
      expect(audits.map((a) => a.action)).toEqual(["guardianship.created", "guardianship.activated"]);
      expect(audits[0]).toMatchObject({ actor_account_id: w.staffA, school_id: w.schoolA });
      const dump = JSON.stringify(audits);
      expect(dump).not.toContain("Ana Souza");
      expect(dump).not.toContain("exemplo.com");
      expect(dump).toContain(w.ward.id);
    }));

  it("a new e-mail creates an invited account and queues ONE invite; accepting it activates the link", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const [fresh] = await tx<{ id: string }[]>`select id from auth.users where id = ${w.other}`;
      expect(fresh).toBeDefined();
      await tx`delete from app.accounts where id = ${w.other}`;
      const out = await asSystem(tx, w.staffA, (sp) => addGuardianSql(executorFor(sp), w.actorA, input(w.ward.id, { email: "novo@exemplo.com" }), { kind: "invite_new" }, w.other));
      expect(out).toEqual({ kind: "created", status: "invited" });
      expect(await tx`select status::text as status from app.accounts where id = ${w.other}`).toEqual([{ status: "invited" }]);
      const invites = await tx`select payload from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${w.other} and status = 'pending'`;
      expect(invites).toHaveLength(1);
      expect(await wardsOf(tx, w.other)).toEqual([]);

      await tx`update app.accounts set status = 'active' where id = ${w.other}`;
      expect(await wardsOf(tx, w.other)).toEqual([]); // invited link: still no access
      const activated = await asSystem(tx, w.other, (sp) => activateGuardianships(executorFor(sp), w.other));
      expect(activated).toBe(1);
      expect(await wardsOf(tx, w.other)).toEqual([{ id: w.ward.id }]);
      const audits = await tx`select action, actor_account_id from app.audit_logs where action = 'guardianship.activated'`;
      expect(audits).toEqual([{ action: "guardianship.activated", actor_account_id: w.other }]);
    }));

  it("at most 2 live links per student; a third is refused, and the database refuses it too", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await link(tx, w, w.g1)).toMatchObject({ kind: "created" });
      expect(await link(tx, w, w.g2)).toMatchObject({ kind: "created" });
      expect(await link(tx, w, w.g3)).toEqual({ kind: "limit" });
      await expectPgError(
        attempt(tx, (sp) => sp`insert into app.guardianships (school_id, member_id, guardian_account_id, guardian_name, relationship, status, activated_at)
          values (${w.schoolA}, ${w.ward.id}, ${w.g3}, 'Terceiro', 'other', 'active', now())`),
        RAISED,
        /at most 2/,
      );
      // A removed link frees its place.
      const [first] = await tx<{ id: string }[]>`select id from app.guardianships where guardian_account_id = ${w.g1}`;
      expect(await asSystem(tx, w.staffA, (sp) => revokeGuardianSql(executorFor(sp), w.actorA, first!.id, "Pedido da família"))).toBe("ok");
      expect(await link(tx, w, w.g3)).toMatchObject({ kind: "created" });
    }));

  it("never two live links of one student to the same account; the same account may guard siblings", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await link(tx, w, w.g1)).toMatchObject({ kind: "created" });
      expect(await link(tx, w, w.g1)).toEqual({ kind: "duplicate" });
      await expectPgError(
        attempt(tx, (sp) => sp`insert into app.guardianships (school_id, member_id, guardian_account_id, guardian_name, relationship, status, activated_at)
          values (${w.schoolA}, ${w.ward.id}, ${w.g1}, 'Repetida', 'other', 'active', now())`),
        "23505",
      );
      expect(await link(tx, w, w.g1, w.sibling.id)).toMatchObject({ kind: "created" });
      expect(await wardsOf(tx, w.g1)).toHaveLength(2);
    }));

  it("only students of the actor school: school B cannot add, an employee or an 18-year-old is refused, the student's own account is refused", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const asB = await asSystem(tx, w.staffB, (sp) => addGuardianSql(executorFor(sp), w.actorB, input(w.ward.id), { kind: "activate", accountId: w.g1 }, null));
      expect(asB).toEqual({ kind: "member_not_found" });
      expect(await tx`select 1 from app.guardianships`).toHaveLength(0);

      const employee = await createMember(tx, w.schoolA, { kind: "employee" });
      expect(await link(tx, w, w.g1, employee.id)).toEqual({ kind: "member_not_found" });
      const adult = await createMember(tx, w.schoolA);
      await tx`update app.members set birth_date = '2000-01-01' where id = ${adult.id}`;
      expect(await link(tx, w, w.g1, adult.id)).toEqual({ kind: "adult" });
      const closed = await createMember(tx, w.schoolA, { status: "cancelled" });
      await tx`update app.members set birth_date = '2014-03-10' where id = ${closed.id}`;
      expect(await link(tx, w, w.g1, closed.id)).toEqual({ kind: "member_not_found" });

      await tx`update app.members set account_id = ${w.g2} where id = ${w.sibling.id}`;
      expect(await link(tx, w, w.g2, w.sibling.id)).toEqual({ kind: "own_account" });
    }));
});

describe("revoking and resending", () => {
  it("school B cannot revoke or resend a link of school A; the reason is stored, never audited; a revoked link is final", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await link(tx, w, w.g1);
      const [row] = await tx<{ id: string }[]>`select id from app.guardianships where guardian_account_id = ${w.g1}`;
      expect(await asSystem(tx, w.staffB, (sp) => revokeGuardianSql(executorFor(sp), w.actorB, row!.id, "Tentativa de outra escola"))).toBe("not_found");
      expect(await asSystem(tx, w.staffB, (sp) => resendGuardianSql(executorFor(sp), w.actorB, row!.id))).toBe("not_found");

      expect(await asSystem(tx, w.staffA, (sp) => revokeGuardianSql(executorFor(sp), w.actorA, row!.id, "Pedido da família"))).toBe("ok");
      const [after] = await tx`select status, revoke_reason, revoked_by from app.guardianships where id = ${row!.id}`;
      expect(after).toEqual({ status: "revoked", revoke_reason: "Pedido da família", revoked_by: w.staffA });
      const [audit] = await tx`select actor_account_id, before, after, justification from app.audit_logs where action = 'guardianship.revoked'`;
      expect(audit).toMatchObject({ actor_account_id: w.staffA, justification: null });
      expect(JSON.stringify(audit)).not.toContain("Pedido da família");
      expect(await asSystem(tx, w.staffA, (sp) => revokeGuardianSql(executorFor(sp), w.actorA, row!.id, "Outra vez"))).toBe("not_found");
      await expectPgError(attempt(tx, (sp) => sp`update app.guardianships set status = 'active', revoked_at = null, revoke_reason = null where id = ${row!.id}`), RAISED, /final/);
      expect(await wardsOf(tx, w.g1)).toEqual([]);
    }));

  it("resend cancels the pending invite of the account and queues a new one; an active link has nothing to resend", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`delete from app.accounts where id = ${w.other}`;
      await asSystem(tx, w.staffA, (sp) => addGuardianSql(executorFor(sp), w.actorA, input(w.ward.id, { email: "novo@exemplo.com" }), { kind: "invite_new" }, w.other));
      const [row] = await tx<{ id: string }[]>`select id from app.guardianships where guardian_account_id = ${w.other}`;
      expect(await asSystem(tx, w.staffA, (sp) => resendGuardianSql(executorFor(sp), w.actorA, row!.id))).toBe("ok");
      const invites = await tx`select status::text as status from app.outbox where topic = 'auth.invite' and payload->>'account_id' = ${w.other} order by id`;
      expect(invites.map((i) => i.status)).toEqual(["failed", "pending"]);

      await link(tx, w, w.g1);
      const [active] = await tx<{ id: string }[]>`select id from app.guardianships where guardian_account_id = ${w.g1}`;
      expect(await asSystem(tx, w.staffA, (sp) => resendGuardianSql(executorFor(sp), w.actorA, active!.id))).toBe("not_invited");
    }));
});

describe("what a guardian session reaches (RLS)", () => {
  it("reads only the active, under-18 ward: not the sibling, not another school, not other people's rows", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await link(tx, w, w.g1);
      expect(await wardsOf(tx, w.g1)).toEqual([{ id: w.ward.id }]);
      expect(await asUser(tx, w.g1, (sp) => sp`select id from app.members order by id`)).toEqual([{ id: w.ward.id }]);
      expect(await asUser(tx, w.g1, (sp) => sp`select id from app.schools`)).toEqual([{ id: w.schoolA }]);
      expect(await asUser(tx, w.g1, (sp) => sp`select id from app.guardianships`)).toHaveLength(1);
      expect(await asUser(tx, w.g2, (sp) => sp`select id from app.guardianships`)).toHaveLength(0);
      expect(await asUser(tx, w.staffA, (sp) => sp`select guardian_name from app.member_guardians(${w.ward.id})`)).toHaveLength(1);
      expect(await asUser(tx, w.staffB, (sp) => sp`select guardian_name from app.member_guardians(${w.ward.id})`)).toHaveLength(0);
      expect(await asUser(tx, w.g1, (sp) => sp`select guardian_name from app.member_guardians(${w.ward.id})`)).toHaveLength(0);
      await expectPgError(asUser(tx, w.g1, (sp) => sp`insert into app.guardianships (school_id, member_id, guardian_account_id, guardian_name, relationship) values (${w.schoolA}, ${w.sibling.id}, ${w.g1}, 'Eu mesmo', 'other')`), PERMISSION_DENIED);
    }));

  it("access stops when the link is revoked, the card is closed, the student turns 18, or the account is suspended; suspended cards stay readable", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await link(tx, w, w.g1);
      await tx`update app.members set status = 'suspended' where id = ${w.ward.id}`;
      expect(await wardsOf(tx, w.g1)).toEqual([{ id: w.ward.id }]);
      for (const status of ["cancelled", "graduated"]) {
        const other = await createMember(tx, w.schoolA);
        await tx`update app.members set birth_date = '2014-03-10' where id = ${other.id}`;
        await link(tx, w, w.g2, other.id);
        expect(await wardsOf(tx, w.g2)).toEqual([{ id: other.id }]);
        await tx`update app.members set status = ${status} where id = ${other.id}`;
        expect(await wardsOf(tx, w.g2)).toEqual([]);
      }
      // Birthday edge in the SCHOOL's calendar day: the 18th birthday today already closes access; tomorrow's does not.
      const [row] = await tx<{ today: string }[]>`select (now() at time zone s.time_zone)::date::text as today from app.schools s where s.id = ${w.schoolA}`;
      const today = row!.today;
      await tx`update app.members set birth_date = (${today}::date - interval '18 years')::date where id = ${w.ward.id}`;
      expect(await wardsOf(tx, w.g1)).toEqual([]);
      await tx`update app.members set birth_date = (${today}::date + interval '1 day' - interval '18 years')::date where id = ${w.ward.id}`;
      expect(await wardsOf(tx, w.g1)).toEqual([{ id: w.ward.id }]);
      await tx`update app.accounts set status = 'suspended' where id = ${w.g1}`;
      expect(await wardsOf(tx, w.g1)).toEqual([]);
    }));

  it("the session context lists open wards as guardian profiles, with the first name only", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await link(tx, w, w.g1);
      const [row] = await asUser(tx, w.g1, (sp) => sp<{ context: { guardians: Array<Record<string, string>> } }[]>`select app.my_session_context(gen_random_uuid()) as context`);
      expect(row?.context.guardians).toHaveLength(1);
      expect(row?.context.guardians[0]).toMatchObject({ member_id: w.ward.id, school_id: w.schoolA, first_name: expect.not.stringContaining(" ") });
      await tx`update app.members set status = 'cancelled' where id = ${w.ward.id}`;
      const [closed] = await asUser(tx, w.g1, (sp) => sp<{ context: { guardians: unknown[] } }[]>`select app.my_session_context(gen_random_uuid()) as context`);
      expect(closed?.context.guardians).toEqual([]);
    }));

  it("a guardian sends the photo and asks for a correction on the ward, and on nobody else", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await link(tx, w, w.g1);
      const [photo] = await asUser(tx, w.g1, (sp) => sp<{ id: string }[]>`insert into app.member_photos (member_id, school_id, storage_path) values (${w.ward.id}, ${w.schoolA}, ${`${w.ward.id}/${randomUUID()}.webp`}) returning id`);
      expect(photo).toBeDefined();
      expect(await asUser(tx, w.g1, (sp) => sp`update app.member_photos set status = 'pending' where id = ${photo!.id} returning id`)).toHaveLength(1);
      await expectPgError(asUser(tx, w.g1, (sp) => sp`insert into app.member_photos (member_id, school_id, storage_path) values (${w.sibling.id}, ${w.schoolA}, ${`${w.sibling.id}/${randomUUID()}.webp`})`), "42501");

      const asked = await asUser(tx, w.g1, (sp) => sp`insert into app.change_requests (school_id, member_id, requester_account_id, field, requested_value_ciphertext)
        values (${w.schoolA}, ${w.ward.id}, ${w.g1}, 'full_name', 'v1:k1:sealed-test-value-0001') returning id`);
      expect(asked).toHaveLength(1);
      await expectPgError(
        asUser(tx, w.g1, (sp) => sp`insert into app.change_requests (school_id, member_id, requester_account_id, field, requested_value_ciphertext)
          values (${w.schoolA}, ${w.sibling.id}, ${w.g1}, 'full_name', 'v1:k1:sealed-test-value-0001')`),
        "42501",
      );
      // The school sees who asked.
      const [who] = await tx`select g.guardian_name from app.change_requests r join app.guardianships g on g.member_id = r.member_id and g.guardian_account_id = r.requester_account_id where r.id = ${asked[0]!.id}`;
      expect(who?.guardian_name).toBe("Ana Souza");
      // Revoked: no more photos, no more requests.
      await tx`update app.guardianships set status = 'revoked', revoked_at = now(), revoke_reason = 'fim' where guardian_account_id = ${w.g1}`;
      await expectPgError(asUser(tx, w.g1, (sp) => sp`insert into app.member_photos (member_id, school_id, storage_path) values (${w.ward.id}, ${w.schoolA}, 'x/z.webp')`), "42501");
    }));

  it("D99: staff who is also the guardian cannot moderate the ward's photo or decide its correction", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await link(tx, w, w.staffA); // the secretaria of school A is also this student's guardian
      const [photo] = await tx<{ id: string }[]>`insert into app.member_photos (member_id, school_id, storage_path, status, submitted_at)
        values (${w.ward.id}, ${w.schoolA}, ${`${w.ward.id}/${randomUUID()}.webp`}, 'pending', now()) returning id`;
      // Every new photo is born a draft (member_photos_new_draft); submit it for review first.
      await asUser(tx, w.staffA, (sp) => sp`update app.member_photos set status = 'pending' where id = ${photo!.id}`); // as the guardian
      await expectPgError(asUser(tx, w.staffA, (sp) => sp`update app.member_photos set status = 'approved' where id = ${photo!.id}`), PERMISSION_DENIED, /own photo/);
      const [req] = await tx<{ id: string }[]>`insert into app.change_requests (school_id, member_id, requester_account_id, field, requested_value_ciphertext)
        values (${w.schoolA}, ${w.ward.id}, ${w.g2}, 'full_name', 'v1:k1:sealed-test-value-0001') returning id`;
      await expectPgError(asUser(tx, w.staffA, (sp) => sp`update app.change_requests set status = 'approved' where id = ${req!.id}`), PERMISSION_DENIED, /own card/);
      // Another secretaria of the same school can.
      await assignRole(tx, w.staffB, "school_staff", { schoolId: w.schoolA });
      expect(await asUser(tx, w.staffB, (sp) => sp`update app.member_photos set status = 'approved' where id = ${photo!.id} returning id`)).toHaveLength(1);
    }));
});
