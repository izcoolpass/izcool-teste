import { randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { planImport, type ImportMode, type ValidRow } from "@/modules/membership/domain/import-plan";
import { memberInput, type RegistrableKind } from "@/modules/membership/domain/member";
import { applyPlanSql, loadSnapshotSql, lockSchoolImports } from "@/modules/membership/infrastructure/import-sql";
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

const schema = memberInput("2026-09-29", { validUntilRequired: false });
function row(line: number, kind: RegistrableKind = "student", extra: Record<string, string> = {}): ValidRow {
  const base = { fullName: `Pessoa Importada ${line}`, cpf: "529.982.247-25", birthDate: "2008-03-14", email: "", phone: "" };
  const input = kind === "student"
    ? schema.parse({ kind, ...base, enrollmentCode: `M${line}`, course: "Direito", classGroup: "", validUntil: "", ...extra })
    : schema.parse({ kind, ...base, jobTitle: "Porteiro", department: "", ...extra });
  return { line, digest: hex64(), input };
}
const sealedFor = (rows: readonly ValidRow[]) => new Map(rows.map((r) => [r.digest, `v1:k1:${randomUUID()}`]));

/** What the app's apply transaction does, as the given staff session. */
async function runImport(tx: Tx, staff: string, schoolId: string, kind: RegistrableKind, mode: ImportMode, rows: ValidRow[], updateSuspended = false) {
  return asUser(tx, staff, async (sp) => {
    const exec = executorFor(sp);
    await lockSchoolImports(exec, schoolId);
    const snapshot = await loadSnapshotSql(exec, schoolId, kind, mode, rows);
    const plan = planImport({ kind, mode, updateSuspended, total: rows.length, rows, errors: [], snapshot });
    const jobId = plan.blocked ? null : await applyPlanSql(exec, schoolId, { kind, mode, filename: "turma.csv" }, plan, sealedFor(rows), staff);
    return { plan, jobId };
  });
}

async function world(tx: Tx, limit = 6000) {
  const [staffA, staffB] = users as [string, string];
  const schoolA = await createSchool(tx, { limit });
  const schoolB = await createSchool(tx);
  await createAccount(tx, staffA);
  await createAccount(tx, staffB);
  await assignRole(tx, staffA, "school_staff", { schoolId: schoolA });
  await assignRole(tx, staffB, "school_staff", { schoolId: schoolB });
  return { staffA, staffB, schoolA, schoolB };
}

describe("member import apply (US3.3) as school staff", () => {
  it("creates members with details, records the job and its audit — and a re-run is all unchanged", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const rows = [row(2), row(3, "student", { email: "Ana@Exemplo.com" })];
      const first = await runImport(tx, w.staffA, w.schoolA, "student", "upsert", rows);
      expect(first.plan.creates).toHaveLength(2);

      const created = await tx`select m.full_name, sd.enrollment_code, sd.source from app.members m join app.student_details sd on sd.member_id = m.id where m.school_id = ${w.schoolA} order by m.full_name`;
      expect(created).toEqual([
        { full_name: "Pessoa Importada 2", enrollment_code: "M2", source: "import" },
        { full_name: "Pessoa Importada 3", enrollment_code: "M3", source: "import" },
      ]);
      const [job] = await tx`select status, created, created_by from app.import_jobs where id = ${first.jobId}`;
      expect(job).toEqual({ status: "applied", created: 2, created_by: w.staffA });
      expect(await tx`select 1 from app.audit_logs where entity_id = ${first.jobId} and action = 'member.import'`).toHaveLength(1);

      const again = await runImport(tx, w.staffA, w.schoolA, "student", "upsert", rows);
      expect(again.plan).toMatchObject({ unchanged: 2, blocked: "nothing_to_do" });
      expect(again.jobId).toBeNull();
    }));

  it("updates changed rows; suspended stay suspended (data only with the opt-in); closed are left alone", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const [a, b, c] = [row(2), row(3), row(4)];
      await runImport(tx, w.staffA, w.schoolA, "student", "upsert", [a!, b!, c!]);
      await tx`update app.members set status = 'suspended' where school_id = ${w.schoolA} and full_name = 'Pessoa Importada 3'`;
      await tx`update app.members set status = 'graduated' where school_id = ${w.schoolA} and full_name = 'Pessoa Importada 4'`;
      const changed = (r: ValidRow) => ({ ...r, input: { ...r.input, course: "Letras" } }) as ValidRow;
      const state = async () => (await tx`select m.status, sd.course from app.members m join app.student_details sd on sd.member_id = m.id
                                          where m.school_id = ${w.schoolA} order by m.full_name`).map((s) => `${s.status}:${s.course}`);

      const skipped = await runImport(tx, w.staffA, w.schoolA, "student", "upsert", [changed(a!), changed(b!), c!]);
      expect(skipped.plan).toMatchObject({ closed: 1, suspendedUpdates: [] });
      expect(skipped.plan.suspendedInFile).toHaveLength(1);
      expect(await state()).toEqual(["active:Letras", "suspended:Direito", "graduated:Direito"]);

      await runImport(tx, w.staffA, w.schoolA, "student", "upsert", [changed(b!)], true);
      expect(await state()).toEqual(["active:Letras", "suspended:Letras", "graduated:Direito"]);
    }));

  it("full sync suspends active students missing from the file (their dependents follow, D18)", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const gone = await createMember(tx, w.schoolA);
      const employee = await createMember(tx, w.schoolA, { kind: "employee" });
      const { plan } = await runImport(tx, w.staffA, w.schoolA, "student", "full_sync", [row(2)]);
      expect(plan.suspensions.map((s) => s.id)).toEqual([gone.id]);
      const [g] = await tx`select status from app.members where id = ${gone.id}`;
      const [e] = await tx`select status from app.members where id = ${employee.id}`;
      expect([g!.status, e!.status]).toEqual(["suspended", "active"]);
    }));

  it("employees: details go to employee_details", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { jobId } = await runImport(tx, w.staffA, w.schoolA, "employee", "upsert", [row(2, "employee")]);
      expect(jobId).not.toBeNull();
      const [d] = await tx`select ed.job_title, m.valid_until from app.members m join app.employee_details ed on ed.member_id = m.id where m.school_id = ${w.schoolA}`;
      expect(d).toEqual({ job_title: "Porteiro", valid_until: null });
    }));

  it("staff cannot import into another school: the plan blocks it, and a forged plan is refused by RLS", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      // Another school is invisible to this session, so its snapshot has no seats: nothing is written.
      const { plan, jobId } = await runImport(tx, w.staffA, w.schoolB, "student", "upsert", [row(2)]);
      expect([plan.blocked, jobId]).toEqual(["over_limit", null]);
      // Even a plan built elsewhere and pushed straight into the write SQL dies at the policy.
      const rows = [row(3)];
      const forged = planImport({ kind: "student", updateSuspended: false, mode: "upsert", total: 1, rows, errors: [], snapshot: { byDigest: new Map(), emailOwners: new Map(), missingActive: [], activeCount: 0, memberLimit: 10 } });
      await expectPgError(asUser(tx, w.staffA, (sp) => applyPlanSql(executorFor(sp), w.schoolB, { kind: "student", mode: "upsert", filename: "x.csv" }, forged, sealedFor(rows), w.staffA)), PERMISSION_DENIED);
      expect(await tx`select 1 from app.members where school_id = ${w.schoolB}`).toHaveLength(0);
    }));

  it("5,000 rows apply in one transaction within the request budget", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const rows = Array.from({ length: 5000 }, (_, i) => row(i + 2));
      const started = Date.now();
      const { plan, jobId } = await runImport(tx, w.staffA, w.schoolA, "student", "upsert", rows);
      const elapsed = Date.now() - started;
      expect(plan.creates).toHaveLength(5000);
      expect(jobId).not.toBeNull();
      console.info(`import of 5000 rows: ${elapsed} ms`);
      expect(elapsed).toBeLessThan(45_000);
    }), 120_000);
});
