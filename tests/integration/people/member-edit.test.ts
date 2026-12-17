import { createHash } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { EditDecision, MemberEditRequest } from "@/modules/membership/application/edit-ports";
import { approveChangeRequestSql, insertChangeRequestSql } from "@/modules/membership/infrastructure/change-request-sql";
import { editMemberSql } from "@/modules/membership/infrastructure/member-edit-sql";
import { memberEditInput, planMemberEdit, toEditEntry } from "@/modules/membership/domain/member-edit";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, expectPgError, sql, UNIQUE_VIOLATION, withRollback, type Tx } from "../support/db";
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

const TODAY = "2026-11-23";
const digest = (cpf: string) => createHash("sha256").update(cpf).digest("hex");

async function world(tx: Tx) {
  const [staffA, staffB, admin, holder] = users as [string, string, string, string];
  const schoolA = await createSchool(tx);
  const schoolB = await createSchool(tx);
  for (const id of [staffA, staffB, admin, holder]) await createAccount(tx, id);
  await assignRole(tx, staffA, "school_staff", { schoolId: schoolA });
  await assignRole(tx, staffB, "school_staff", { schoolId: schoolB });
  await assignRole(tx, admin, "super_admin");
  const student = await createMember(tx, schoolA);
  await tx`insert into app.student_details (member_id, school_id, enrollment_code, course, class_group) values (${student.id}, ${schoolA}, 'A1', 'Inglês', '4B')`;
  const active = await createMember(tx, schoolA, { accountId: holder });
  return { staffA, staffB, admin, holder, schoolA, schoolB, student, active };
}

/** The use case's decision, as the application builds it, run inside the real transaction. */
function edit(tx: Tx, accountId: string, req: MemberEditRequest, raw: Record<string, string>) {
  const patch = memberEditInput(TODAY).parse({ memberId: req.memberId, kind: req.kind, ...raw });
  const decide = (stored: Parameters<Parameters<typeof editMemberSql>[2]>[0]): EditDecision => {
    const plan = planMemberEdit({ ...stored, cpfMasked: "***.***.***-**" }, patch, { mode: req.mode, today: TODAY, digest });
    if (!plan.ok) return plan;
    const cpf = plan.changes.cpf;
    return { ok: true, plan, cpf: cpf ? { digest: digest(cpf), sealed: `v1:k1:sealed-${cpf}` } : null };
  };
  return asUser(tx, accountId, (sp) => editMemberSql(executorFor(sp), req, decide));
}

const school = (schoolId: string, memberId: string, over: Partial<MemberEditRequest> = {}): MemberEditRequest => ({ schoolId, memberId, kind: "student", mode: "school", reason: null, ...over });

describe("editing a member (D128)", () => {
  it("school staff change class, course, enrollment, validity and phone; one audit row has before and after", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const out = await edit(tx, w.staffA, school(w.schoolA, w.student.id), { classGroup: "5A", course: "Francês", enrollmentCode: "B2", validUntil: "31/12/2027", phone: "(11) 98765-4321", cpf: "" });
      expect(out).toEqual({ changed: expect.arrayContaining(["class_group", "course", "enrollment_code", "valid_until", "phone"]) });
      const [m] = await tx`select valid_until::text as valid_until, phone from app.members where id = ${w.student.id}`;
      expect(m).toEqual({ valid_until: "2027-12-31", phone: "+5511987654321" });
      const [d] = await tx`select class_group, course, enrollment_code from app.student_details where member_id = ${w.student.id}`;
      expect(d).toEqual({ class_group: "5A", course: "Francês", enrollment_code: "B2" });
      const audits = await tx`select actor_account_id, school_id, before, after, justification from app.audit_logs where action = 'member.update' and entity_id = ${w.student.id}`;
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({ actor_account_id: w.staffA, school_id: w.schoolA, justification: null });
      expect(audits[0]?.before).toMatchObject({ class_group: "4B", course: "Inglês", enrollment_code: "A1" });
      expect(audits[0]?.after).toMatchObject({ class_group: "5A", course: "Francês", enrollment_code: "B2", valid_until: "2027-12-31", phone: "changed" });
    }));

  it("nothing changed writes nothing and audits nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await edit(tx, w.staffA, school(w.schoolA, w.student.id), { classGroup: "4B", course: "Inglês" })).toEqual({ refusal: { reason: "nothing_changed" } });
      expect(await tx`select 1 from app.audit_logs where action = 'member.update' and entity_id = ${w.student.id}`).toHaveLength(0);
    }));

  it("before activation the school corrects name, CPF and birth date; the audit keeps the CPF masked", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const out = await edit(tx, w.staffA, school(w.schoolA, w.student.id), { fullName: "Ana Maria Souza", cpf: "529.982.247-25", birthDate: "06/03/2008" });
      expect(out).toEqual({ changed: expect.arrayContaining(["full_name", "cpf", "birth_date"]) });
      const [m] = await tx`select full_name, cpf_digest, cpf_ciphertext, birth_date::text as birth_date from app.members where id = ${w.student.id}`;
      expect(m).toEqual({ full_name: "Ana Maria Souza", cpf_digest: digest("52998224725"), cpf_ciphertext: "v1:k1:sealed-52998224725", birth_date: "2008-03-06" });
      const [audit] = await tx`select before, after from app.audit_logs where action = 'member.update' and entity_id = ${w.student.id}`;
      expect(JSON.stringify(audit)).not.toContain("52998224725");
      expect(audit?.after).toMatchObject({ cpf: "changed", birth_date: "changed", full_name: "changed" });
    }));

  it("after activation the school cannot change name, CPF, birth date or e-mail; the super admin can, with a reason", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const locked = await edit(tx, w.staffA, school(w.schoolA, w.active.id), { fullName: "Outro Nome" });
      expect(locked).toMatchObject({ refusal: { reason: "locked", fields: { fullName: [expect.any(String)] } } });
      expect(await edit(tx, w.staffA, school(w.schoolA, w.active.id), { email: "novo@exemplo.com" })).toMatchObject({ refusal: { reason: "locked" } });

      const out = await edit(tx, w.admin, school(w.schoolA, w.active.id, { mode: "admin", reason: "Documento conferido na secretaria" }), { fullName: "Outro Nome", birthDate: "01/02/2007", email: "novo@exemplo.com" });
      expect(out).toEqual({ changed: expect.arrayContaining(["full_name", "birth_date", "email"]) });
      const [audit] = await tx`select actor_account_id, school_id, justification, before, after from app.audit_logs where action = 'support.member_update' and entity_id = ${w.active.id}`;
      expect(audit).toMatchObject({ actor_account_id: w.admin, school_id: w.schoolA, justification: "Documento conferido na secretaria" });
      expect(audit?.after).toMatchObject({ full_name: "changed", birth_date: "changed", email: "changed" });
    }));

  it("tenant isolation: another school's staff cannot read or change the member; the super admin reaches any school", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await edit(tx, w.staffB, school(w.schoolA, w.student.id), { classGroup: "Z" })).toBe("not_found");
      expect(await edit(tx, w.staffB, school(w.schoolB, w.student.id), { classGroup: "Z" })).toBe("not_found");
      const [d] = await tx`select class_group from app.student_details where member_id = ${w.student.id}`;
      expect(d?.class_group).toBe("4B");
      expect(await edit(tx, w.admin, school(w.schoolA, w.student.id, { mode: "admin", reason: "Correção de turma pedida" }), { classGroup: "Z" })).toEqual({ changed: ["class_group"] });
    }));

  it("staff never edit a card of their own household (D99)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const own = await createMember(tx, w.schoolA, { accountId: w.staffA });
      expect(await edit(tx, w.staffA, school(w.schoolA, own.id), { classGroup: "Z" })).toBe("own_card");
    }));

  it("a CPF already used in the school raises the unique violation; the other school may reuse it", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const taken = await createMember(tx, w.schoolA, { cpfDigest: digest("11144477735") });
      await createMember(tx, w.schoolB, { cpfDigest: digest("39053344705") });
      expect(taken.id).toBeTruthy();
      await expectPgError(edit(tx, w.staffA, school(w.schoolA, w.student.id), { cpf: "111.444.777-35" }), UNIQUE_VIOLATION);
      expect(await edit(tx, w.staffA, school(w.schoolA, w.student.id), { cpf: "390.533.447-05" })).toEqual({ changed: ["cpf"] });
    }));

  it("a duplicate e-mail in the school is refused by the unique index", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.members set email = 'dono@exemplo.com' where id = ${w.active.id}`;
      await expectPgError(edit(tx, w.staffA, school(w.schoolA, w.student.id), { email: "dono@exemplo.com" }), UNIQUE_VIOLATION);
    }));
});

describe("app.member_edit_history", () => {
  const history = (tx: Tx, accountId: string, memberId: string) =>
    asUser(tx, accountId, (sp) => sp<{ entry_id: string; action: string; actor_name: string | null; actor_role: string | null; before_value: unknown; after_value: unknown; reason: string | null }[]>`
      select entry_id, action, actor_name, actor_role, before_value, after_value, reason from app.member_edit_history(${memberId}::uuid)`);

  it("lists the school's and the support's edits newest first with author and role, to secretaria and super admin only", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await edit(tx, w.staffA, school(w.schoolA, w.student.id), { classGroup: "5A" });
      await edit(tx, w.admin, school(w.schoolA, w.student.id, { mode: "admin", reason: "Documento conferido na secretaria" }), { course: "Francês" });
      await tx`select app.write_audit('member.status', 'member', ${w.student.id}::uuid, ${w.schoolA}::uuid, null, null, '{"status":"suspended"}'::jsonb, 'x')`;

      const fromStaff = await history(tx, w.staffA, w.student.id);
      expect(fromStaff.map((r) => r.action)).toEqual(["support.member_update", "member.update"]);
      expect(fromStaff.map((r) => r.actor_role)).toEqual(["super_admin", "school_staff"]);
      expect(fromStaff[0]?.reason).toBe("Documento conferido na secretaria");
      expect(toEditEntry({ id: "x", at: "2026-11-23 10:00:00+00", action: fromStaff[1]!.action, actorName: fromStaff[1]!.actor_name, actorRole: fromStaff[1]!.actor_role, before: fromStaff[1]!.before_value as never, after: fromStaff[1]!.after_value as never, reason: null }).changes)
        .toEqual([{ label: "Turma", before: "4B", after: "5A" }]);
      expect((await history(tx, w.admin, w.student.id))).toHaveLength(2);
      // Another school's staff sees nothing, and a member of another card is not mixed in.
      expect(await history(tx, w.staffB, w.student.id)).toHaveLength(0);
      expect(await history(tx, w.staffA, w.active.id)).toHaveLength(0);
    }));
});

describe("birth date correction requests (D128)", () => {
  it("the new field value is accepted and approval applies the stored day to the card", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await asUser(tx, w.holder, (sp) => insertChangeRequestSql(executorFor(sp), { accountId: w.holder, memberId: w.active.id, schoolId: w.schoolA }, "birth_date", "v1:k1:iv-iv-iv-iv:body-body:tag-tag-tag"));
      const [request] = await tx<{ id: string }[]>`select id from app.change_requests where member_id = ${w.active.id} and field = 'birth_date'`;
      const outcome = await asUser(tx, w.staffA, (sp) =>
        approveChangeRequestSql(executorFor(sp), w.schoolA, request!.id, (field) => {
          expect(field).toBe("birth_date");
          return { field: "birth_date", birthDate: "2007-02-01" };
        }),
      );
      expect(outcome).toBe("ok");
      const [m] = await tx`select birth_date::text as birth_date from app.members where id = ${w.active.id}`;
      expect(m?.birth_date).toBe("2007-02-01");
      const history = await asUser(tx, w.staffA, (sp) => sp`select action, after_value from app.member_edit_history(${w.active.id}::uuid)`);
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({ action: "member.change_request", after_value: { field: "birth_date", status: "approved" } });
    }));
});
