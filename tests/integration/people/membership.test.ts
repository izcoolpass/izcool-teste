import { randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memberInput } from "@/modules/membership/domain/member";
import { insertMemberSql, membershipErrorOf, revealCpfSql, revealEmailSql, setMemberStatusSql } from "@/modules/membership/infrastructure/member-sql";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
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

const student = memberInput("2026-09-29").parse({
  kind: "student", fullName: "Aluna Integração", cpf: "529.982.247-25", birthDate: "14/03/2008", email: "", phone: "",
  enrollmentCode: "2026-001", course: "Direito", classGroup: "1A", validUntil: "31/12/2027",
});
const sealed = () => ({ digest: hex64(), sealed: `v1:k1:${randomUUID()}` });

async function world(tx: Tx, limit = 200) {
  const [staffA, staffB] = users as [string, string];
  const schoolA = await createSchool(tx, { limit });
  const schoolB = await createSchool(tx);
  await createAccount(tx, staffA);
  await createAccount(tx, staffB);
  await assignRole(tx, staffA, "school_staff", { schoolId: schoolA });
  await assignRole(tx, staffB, "school_staff", { schoolId: schoolB });
  return { staffA, staffB, schoolA, schoolB };
}

describe("member registration as school staff (US3.1, RLS)", () => {
  it("creates the member with a school-prefixed code, its details and an audit row without PII — in one go", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { memberId } = await asUser(tx, w.staffA, (sp) => insertMemberSql(executorFor(sp), w.schoolA, student, sealed()));

      const [m] = await tx`select m.member_code, s.member_code_prefix, m.valid_until::text as valid_until, m.status
                             from app.members m join app.schools s on s.id = m.school_id where m.id = ${memberId}`;
      expect(m!.member_code.startsWith(`${m!.member_code_prefix}-`)).toBe(true);
      expect(m).toMatchObject({ valid_until: "2027-12-31", status: "active" });
      const [d] = await tx`select enrollment_code, course, class_group from app.student_details where member_id = ${memberId}`;
      expect(d).toEqual({ enrollment_code: "2026-001", course: "Direito", class_group: "1A" });
      const [audit] = await tx`select action, actor_account_id, school_id, after::text as after from app.audit_logs where entity_id = ${memberId}`;
      expect(audit).toMatchObject({ action: "member.create", actor_account_id: w.staffA, school_id: w.schoolA });
      expect(audit!.after).not.toContain("Aluna");
    }));

  it("staff cannot register into another school (IDOR is refused by RLS)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(asUser(tx, w.staffA, (sp) => insertMemberSql(executorFor(sp), w.schoolB, student, sealed())), PERMISSION_DENIED);
    }));

  it("the plan cap and the one-card-per-school rule come back as typed outcomes", () =>
    withRollback(async (tx) => {
      const w = await world(tx, 1);
      const cpf = sealed();
      await createMember(tx, w.schoolA, { cpfDigest: cpf.digest });
      const capped = await asUser(tx, w.staffA, (sp) => insertMemberSql(executorFor(sp), w.schoolA, student, sealed())).catch((e: unknown) => e);
      expect(membershipErrorOf(capped)).toBe("member_limit");

      await tx`update app.schools set member_limit = 10 where id = ${w.schoolA}`;
      const duplicate = await asUser(tx, w.staffA, (sp) => insertMemberSql(executorFor(sp), w.schoolA, student, cpf)).catch((e: unknown) => e);
      expect(membershipErrorOf(duplicate)).toEqual({ conflicts: { cpf: expect.any(Array) } });
    }));
});

describe("member status (lifecycle + ownership)", () => {
  it("suspends and reactivates with an audited reason; a closed link never reopens", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { id } = await createMember(tx, w.schoolA);
      const run = (status: "active" | "suspended" | "graduated") =>
        asUser(tx, w.staffA, (sp) => setMemberStatusSql(executorFor(sp), w.schoolA, id, status, "Motivo de teste"));

      expect(await run("suspended")).toBe("ok");
      expect(await run("active")).toBe("ok");
      expect(await run("graduated")).toBe("ok");
      expect(await run("active")).toBe("invalid_transition");
      const [row] = await tx`select status, closed_at is not null as closed from app.members where id = ${id}`;
      expect(row).toEqual({ status: "graduated", closed: true });
      const audits = await tx`select justification from app.audit_logs where entity_id = ${id} and action = 'member.status'`;
      expect(audits).toHaveLength(3);
    }));

  it("another school's member is not found, whether the id is passed with the right or the wrong school", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { id } = await createMember(tx, w.schoolB);
      expect(await asUser(tx, w.staffA, (sp) => setMemberStatusSql(executorFor(sp), w.schoolA, id, "suspended", "Tentativa"))).toBe("not_found");
      expect(await asUser(tx, w.staffA, (sp) => setMemberStatusSql(executorFor(sp), w.schoolB, id, "suspended", "Tentativa"))).toBe("not_found");
      const [row] = await tx`select status from app.members where id = ${id}`;
      expect(row).toEqual({ status: "active" });
    }));

  it("reactivating over the plan cap is refused", () =>
    withRollback(async (tx) => {
      const w = await world(tx, 1);
      const { id } = await createMember(tx, w.schoolA, { status: "suspended" });
      await createMember(tx, w.schoolA);
      const error = await asUser(tx, w.staffA, (sp) => setMemberStatusSql(executorFor(sp), w.schoolA, id, "active", "Voltou")).catch((e: unknown) => e);
      expect(membershipErrorOf(error)).toBe("member_limit");
    }));
});

describe("full CPF reveal (audited)", () => {
  it("returns the sealed CPF of an own-school card and writes member.cpf_reveal in the same transaction", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { id } = await createMember(tx, w.schoolA);
      const sealedCpf = await asUser(tx, w.staffA, (sp) => revealCpfSql(executorFor(sp), w.schoolA, id));
      expect(sealedCpf).toMatch(/^v1:k1:/);
      const [audit] = await tx`select actor_account_id, school_id from app.audit_logs where entity_id = ${id} and action = 'member.cpf_reveal'`;
      expect(audit).toEqual({ actor_account_id: w.staffA, school_id: w.schoolA });
    }));

  it("another school's card reveals nothing and leaves no audit row", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { id } = await createMember(tx, w.schoolB);
      expect(await asUser(tx, w.staffA, (sp) => revealCpfSql(executorFor(sp), w.schoolB, id))).toBeNull();
      expect(await tx`select 1 from app.audit_logs where entity_id = ${id} and action = 'member.cpf_reveal'`).toHaveLength(0);
    }));
});

describe("login e-mail reveal (audited, D176)", () => {
  it("returns the account e-mail of an own-school activated card and writes one member.email_reveal row", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { id } = await createMember(tx, w.schoolA, { accountId: w.staffB });
      const [account] = await tx`select email::text as email from app.accounts where id = ${w.staffB}`;
      const email = await asUser(tx, w.staffA, (sp) => revealEmailSql(executorFor(sp), w.schoolA, id));
      expect(email).toBe(account!.email);
      const rows = await tx`select actor_account_id, school_id from app.audit_logs where entity_id = ${id} and action = 'member.email_reveal'`;
      expect(rows).toEqual([{ actor_account_id: w.staffA, school_id: w.schoolA }]);
    }));

  it("another school's card and a card without an account reveal nothing and leave no audit row", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const other = await createMember(tx, w.schoolB, { accountId: w.staffB });
      const bare = await createMember(tx, w.schoolA);
      expect(await asUser(tx, w.staffA, (sp) => revealEmailSql(executorFor(sp), w.schoolB, other.id))).toBeNull();
      expect(await asUser(tx, w.staffA, (sp) => revealEmailSql(executorFor(sp), w.schoolA, bare.id))).toBeNull();
      expect(await tx`select 1 from app.audit_logs where action = 'member.email_reveal' and entity_id in (${other.id}, ${bare.id})`).toHaveLength(0);
    }));
});
