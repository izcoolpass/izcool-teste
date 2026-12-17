import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { IssuedCard, MemberCorrection } from "@/modules/membership/application/ports";
import { issueActivationCodesSql } from "@/modules/membership/infrastructure/activation-code-store";
import { approveChangeRequestSql, insertChangeRequestSql, rejectChangeRequestSql } from "@/modules/membership/infrastructure/change-request-sql";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, expectPgError, PERMISSION_DENIED, RAISED, sql, UNIQUE_VIOLATION, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createSchool, hex64 } from "../support/fixtures";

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

const SEALED = "v1:k1:iv-iv-iv-iv:body-body:tag-tag-tag";

async function world(tx: Tx) {
  const [staffA, staffB, holder, other] = users as [string, string, string, string];
  const schoolA = await createSchool(tx);
  const schoolB = await createSchool(tx);
  for (const id of [staffA, staffB, holder, other]) await createAccount(tx, id);
  await assignRole(tx, staffA, "school_staff", { schoolId: schoolA });
  await assignRole(tx, staffB, "school_staff", { schoolId: schoolB });
  const card = await createMember(tx, schoolA, { accountId: holder });
  const otherCard = await createMember(tx, schoolA, { accountId: other });
  return { staffA, staffB, holder, other, schoolA, schoolB, card, otherCard };
}

const issue = (tx: Tx, staff: string, schoolId: string, digests: string[], opts: { replace?: boolean; classGroup?: string | null; kind?: "student" | "employee" } = {}) =>
  asUser(tx, staff, (sp) => issueActivationCodesSql(executorFor(sp), schoolId, { kind: opts.kind ?? "student", classGroup: opts.classGroup ?? null, replace: opts.replace ?? false }, digests));

describe("activation codes in bulk (US3.5)", () => {
  it("issues only to active cards without an account, in name order, and audits the batch", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const fresh = await createMember(tx, w.schoolA);
      const second = await createMember(tx, w.schoolA);
      await createMember(tx, w.schoolA, { status: "suspended" });
      await createMember(tx, w.schoolA, { kind: "employee" });

      const issued = await issue(tx, w.staffA, w.schoolA, [hex64(), hex64(), hex64()]);
      expect(issued.map((c) => c.memberId).sort()).toEqual([fresh.id, second.id].sort());
      expect(issued.map((c) => c.ord)).toEqual([1, 2]);
      const stored = await tx`select member_id, created_by, used_at from app.activation_codes where school_id = ${w.schoolA}`;
      expect(stored).toHaveLength(2);
      expect(stored.every((r) => r.created_by === w.staffA && r.used_at === null)).toBe(true);
      const [audit] = await tx`select after from app.audit_logs where action = 'activation_codes.issue' and school_id = ${w.schoolA}`;
      expect(audit?.after).toMatchObject({ issued: 2, replace: false, kind: "student" });
    }));

  it("keeps codes still valid unless `replace` is on; a replaced code gets a new digest", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const fresh = await createMember(tx, w.schoolA);
      const first = hex64();
      await issue(tx, w.staffA, w.schoolA, [first]);
      expect(await issue(tx, w.staffA, w.schoolA, [hex64()])).toEqual([]);

      const next = hex64();
      expect(await issue(tx, w.staffA, w.schoolA, [next], { replace: true })).toHaveLength(1);
      const [row] = await tx`select code_digest from app.activation_codes where member_id = ${fresh.id}`;
      expect(row?.code_digest).toBe(next);
    }));

  it("filters students by class group", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const inGroup = await createMember(tx, w.schoolA);
      const elsewhere = await createMember(tx, w.schoolA);
      await tx`insert into app.student_details (member_id, school_id, class_group) values (${inGroup.id}, ${w.schoolA}, 'ING-4B'), (${elsewhere.id}, ${w.schoolA}, 'ING-1A')`;
      const issued = await issue(tx, w.staffA, w.schoolA, [hex64(), hex64()], { classGroup: "ING-4B" });
      expect(issued.map((c) => c.memberId)).toEqual([inGroup.id]);
    }));

  it("refuses another school's staff, oversized batches and malformed digests; sessions never read the codes", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await createMember(tx, w.schoolA);
      await expectPgError(issue(tx, w.staffB, w.schoolA, [hex64()]), PERMISSION_DENIED);
      await expectPgError(issue(tx, w.staffA, w.schoolA, Array.from({ length: 501 }, () => hex64())), RAISED);
      await expectPgError(issue(tx, w.staffA, w.schoolA, ["not-a-digest"]), RAISED);
      await expectPgError(asUser(tx, w.staffA, (sp) => sp`select 1 from app.activation_codes`), PERMISSION_DENIED);
    }));
});

describe("activation codes under concurrency (D87)", () => {
  /** Polls until a statement mentioning `needle` is blocked on a lock (the second batch waiting on the first). */
  async function untilBlocked(needle: string) {
    for (let i = 0; i < 100; i++) {
      const [row] = await sql<{ n: number }[]>`
        select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and query like ${`%${needle}%`}`;
      if ((row?.n ?? 0) > 0) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`no statement with ${needle} ever waited on a lock`);
  }

  it.each([
    { replace: false, prior: false, label: "without `replace`" },
    { replace: true, prior: false, label: "with `replace`, on a card that had no code" },
    { replace: true, prior: true, label: "with `replace`, on a card whose code the other batch just swapped" },
  ])("a batch $label never overwrites a code a concurrent batch just wrote", async ({ replace, prior }) => {
    const [staff] = users as [string];
    // Committed on purpose: the second connection must see them. Removed in `finally`; no audit row commits.
    const { school, card } = await sql.begin(async (tx) => {
      await createAccount(tx, staff);
      const school = await createSchool(tx);
      await assignRole(tx, staff, "school_staff", { schoolId: school });
      const card = await createMember(tx, school);
      if (prior) await tx`insert into app.activation_codes (member_id, school_id, code_digest) values (${card.id}, ${school}, ${hex64()})`;
      return { school, card };
    });
    let release = () => {};
    try {
      const first = hex64();
      const released = new Promise<void>((r) => (release = r));
      let wrote = () => {};
      const written = new Promise<void>((r) => (wrote = r));
      // Batch 1 has written its code and not committed yet: batch 2's snapshot still sees the card's previous state.
      const batch1 = sql.begin(async (tx) => {
        if (prior) await tx`update app.activation_codes set code_digest = ${first} where member_id = ${card.id}`;
        else await tx`insert into app.activation_codes (member_id, school_id, code_digest) values (${card.id}, ${school}, ${first})`;
        wrote();
        await released;
      });
      await written;
      let issued: IssuedCard[] | null = null;
      const batch2 = withRollback(async (tx) => {
        issued = await issue(tx, staff, school, [hex64()], { replace });
      });
      await untilBlocked("issue_activation_codes");
      release();
      await batch1;
      await batch2;

      expect(issued).toEqual([]);
      const [row] = await sql`select code_digest from app.activation_codes where member_id = ${card.id}`;
      expect(row?.code_digest).toBe(first);
    } finally {
      release();
      await sql`delete from app.activation_codes where school_id = ${school}`;
      await sql`delete from app.members where school_id = ${school}`;
      await sql`delete from app.role_assignments where school_id = ${school}`;
      await sql`delete from app.school_settings where school_id = ${school}`;
      await sql`delete from app.schools where id = ${school}`;
      await sql`delete from app.accounts where id = ${staff}`;
    }
  });
});

const request = (tx: Tx, account: string, memberId: string, schoolId: string, field: "full_name" | "cpf" = "full_name") =>
  asUser(tx, account, (sp) => insertChangeRequestSql(executorFor(sp), { accountId: account, memberId, schoolId }, field, SEALED));

const toName = (fullName: string) => (): MemberCorrection => ({ field: "full_name", fullName });

describe("correction requests (US3.4)", () => {
  it("a member asks only for their own card, one pending request per field", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await request(tx, w.holder, w.card.id, w.schoolA);
      await expectPgError(request(tx, w.holder, w.otherCard.id, w.schoolA), PERMISSION_DENIED);
      await expectPgError(request(tx, w.holder, w.card.id, w.schoolA), UNIQUE_VIOLATION, /change_requests_one_pending_per_field/);
      await request(tx, w.holder, w.card.id, w.schoolA, "cpf");

      // Once decided, the same field may be asked again.
      const [req] = await tx<{ id: string }[]>`select id from app.change_requests where member_id = ${w.card.id} and field = 'full_name'`;
      await asUser(tx, w.staffA, (sp) => rejectChangeRequestSql(executorFor(sp), w.schoolA, req!.id, "Documento ilegível"));
      await request(tx, w.holder, w.card.id, w.schoolA);
    }));

  it("only an active card files a request; staff still decide one pending on a card suspended since", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await request(tx, w.holder, w.card.id, w.schoolA);
      await tx`update app.members set status = 'suspended' where id = ${w.card.id}`;
      await expectPgError(request(tx, w.holder, w.card.id, w.schoolA, "cpf"), RAISED, /card is not active/);

      const [req] = await tx<{ id: string }[]>`select id from app.change_requests where member_id = ${w.card.id}`;
      expect(await asUser(tx, w.staffA, (sp) => approveChangeRequestSql(executorFor(sp), w.schoolA, req!.id, toName("Nome Corrigido Silva")))).toBe("ok");
    }));

  it("a decision is final: neither its status nor its reason can change afterwards", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await request(tx, w.holder, w.card.id, w.schoolA);
      const [req] = await tx<{ id: string }[]>`select id from app.change_requests where member_id = ${w.card.id}`;
      await asUser(tx, w.staffA, (sp) => rejectChangeRequestSql(executorFor(sp), w.schoolA, req!.id, "Documento ilegível"));

      await expectPgError(asUser(tx, w.staffA, (sp) => sp`update app.change_requests set reason = 'Outro motivo' where id = ${req!.id}`), RAISED, /already decided/);
      await expectPgError(asUser(tx, w.staffA, (sp) => sp`update app.change_requests set status = 'approved' where id = ${req!.id}`), RAISED, /already decided/);
      const [decided] = await tx`select status, reason from app.change_requests where id = ${req!.id}`;
      expect(decided).toEqual({ status: "rejected", reason: "Documento ilegível" });
    }));

  it("approval applies the new name, decides the request once and audits it — as the school's own staff only", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await request(tx, w.holder, w.card.id, w.schoolA);
      const [req] = await tx<{ id: string }[]>`select id from app.change_requests where member_id = ${w.card.id}`;
      const approve = (staff: string, school: string) => asUser(tx, staff, (sp) => approveChangeRequestSql(executorFor(sp), school, req!.id, toName("Nome Corrigido Silva")));

      expect(await approve(w.staffB, w.schoolB)).toBe("not_found");
      expect(await approve(w.staffA, w.schoolA)).toBe("ok");
      expect(await approve(w.staffA, w.schoolA)).toBe("already_decided");

      const [member] = await tx`select full_name from app.members where id = ${w.card.id}`;
      expect(member?.full_name).toBe("Nome Corrigido Silva");
      const [decided] = await tx`select status, reviewed_by from app.change_requests where id = ${req!.id}`;
      expect(decided).toEqual({ status: "approved", reviewed_by: w.staffA });
      const audits = await tx`select after from app.audit_logs where action = 'member.change_request' and entity_id = ${w.card.id}`;
      expect(audits).toHaveLength(1);
      expect(JSON.stringify(audits[0]?.after)).not.toContain("Nome Corrigido");
    }));

  it("a CPF already carded in the school is refused by the DB; a rejection stores its reason", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const taken = hex64();
      await createMember(tx, w.schoolA, { cpfDigest: taken });
      await request(tx, w.holder, w.card.id, w.schoolA, "cpf");
      const [req] = await tx<{ id: string }[]>`select id from app.change_requests where member_id = ${w.card.id}`;
      const toTaken = (): MemberCorrection => ({ field: "cpf", cpfDigest: taken, cpfSealed: SEALED });
      await expectPgError(asUser(tx, w.staffA, (sp) => approveChangeRequestSql(executorFor(sp), w.schoolA, req!.id, toTaken)), UNIQUE_VIOLATION);

      expect(await asUser(tx, w.staffA, (sp) => rejectChangeRequestSql(executorFor(sp), w.schoolA, req!.id, "CPF de outra pessoa"))).toBe("ok");
      const [decided] = await tx`select status, reason from app.change_requests where id = ${req!.id}`;
      expect(decided).toEqual({ status: "rejected", reason: "CPF de outra pessoa" });
    }));
});
