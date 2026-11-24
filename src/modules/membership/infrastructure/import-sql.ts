import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { failedLines, type ExistingMember, type ImportMode, type ImportPlan, type Snapshot, type ValidRow } from "../domain/import-plan";
import type { RegistrableKind } from "../domain/member";

/**
 * US3.3 SQL inside the caller's transaction (the staff session: RLS and column grants apply).
 * Sets travel as ONE jsonb parameter each (`::text::jsonb`, D84) and are expanded with
 * jsonb_to_recordset — no statement per row, whatever the file size.
 */

const json = (value: unknown) => sql`${JSON.stringify(value)}::text::jsonb`;

type ExistingRecord = {
  id: string; cpf_digest: string; kind: ExistingMember["kind"]; status: ExistingMember["status"]; full_name: string; birth_date: string;
  email: string | null; phone: string | null; valid_until: string | null; enrollment_code: string | null; course: string | null;
  class_group: string | null; job_title: string | null; department: string | null; activated: boolean;
};

export async function loadSnapshotSql(tx: SqlExecutor, schoolId: string, kind: RegistrableKind, mode: ImportMode, rows: readonly ValidRow[]): Promise<Snapshot> {
  const digests = json(rows.map((r) => r.digest));
  const emails = json(rows.flatMap((r) => (r.input.email ? [r.input.email] : [])));
  const matched = await tx.execute<ExistingRecord>(sql`
    select m.id, m.cpf_digest, m.kind, m.status, m.full_name, m.birth_date::text as birth_date, lower(m.email::text) as email, m.phone,
           m.valid_until::text as valid_until, sd.enrollment_code, sd.course, sd.class_group, ed.job_title, ed.department,
           m.account_id is not null as activated
      from app.members m
      left join app.student_details sd on sd.member_id = m.id
      left join app.employee_details ed on ed.member_id = m.id
     where m.school_id = ${schoolId} and m.cpf_digest in (select jsonb_array_elements_text(${digests}))`);
  const owners = await tx.execute<{ id: string; email: string }>(sql`
    select id, lower(email::text) as email from app.members
     where school_id = ${schoolId} and email in (select e::extensions.citext from jsonb_array_elements_text(${emails}) e)`);
  const missing = mode === "full_sync" && kind === "student"
    ? await tx.execute<{ id: string; full_name: string }>(sql`
        select id, full_name from app.members
         where school_id = ${schoolId} and kind = 'student' and status = 'active'
           and cpf_digest not in (select jsonb_array_elements_text(${digests}))
         order by full_name`)
    : [];
  const [counts] = await tx.execute<{ active: number; member_limit: number }>(sql`
    select (select count(*)::int from app.members where school_id = ${schoolId} and kind in ('student', 'employee') and status = 'active') as active,
           member_limit from app.schools where id = ${schoolId}`);
  return {
    byDigest: new Map(matched.map((m) => [m.cpf_digest, {
      id: m.id, kind: m.kind, status: m.status, fullName: m.full_name, birthDate: m.birth_date, email: m.email, phone: m.phone,
      validUntil: m.valid_until, enrollmentCode: m.enrollment_code, course: m.course, classGroup: m.class_group, jobTitle: m.job_title, department: m.department, activated: m.activated,
    }])),
    emailOwners: new Map(owners.map((o) => [o.email, o.id])),
    missingActive: missing.map((m) => ({ id: m.id, fullName: m.full_name })),
    activeCount: Number(counts?.active ?? 0),
    memberLimit: Number(counts?.member_limit ?? 0),
  };
}

/** Serializes imports of one school: two concurrent applies re-plan one after the other. */
export async function lockSchoolImports(tx: SqlExecutor, schoolId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`member_import:${schoolId}`}, 0))`);
}

/**
 * Writes an unblocked plan. Order matters for the plan cap trigger: suspensions free seats before
 * creations take them. Nobody is ever reactivated here. Returns the import job id.
 */
export async function applyPlanSql(
  tx: SqlExecutor,
  schoolId: string,
  meta: { kind: RegistrableKind; mode: ImportMode; filename: string },
  plan: ImportPlan,
  sealed: ReadonlyMap<string, string>,
  accountId: string,
): Promise<string> {
  const { kind } = meta;
  if (plan.suspensions.length > 0) {
    await tx.execute(sql`update app.members set status = 'suspended'
      where school_id = ${schoolId} and kind = 'student' and status = 'active'
        and id in (select (jsonb_array_elements_text(${json(plan.suspensions.map((s) => s.id))}))::uuid)`);
  }

  const changes = [...plan.updates, ...plan.suspendedUpdates].map((c) => ({
    id: c.id, full_name: c.values.fullName, birth_date: c.values.birthDate, email: c.values.email, phone: c.values.phone, valid_until: c.values.validUntil,
  }));
  if (changes.length > 0) {
    await tx.execute(sql`update app.members m
      set full_name = r.full_name, birth_date = r.birth_date::date, email = r.email, phone = r.phone, valid_until = r.valid_until::date
      from jsonb_to_recordset(${json(changes)}) as r(id uuid, full_name text, birth_date text, email text, phone text, valid_until text)
      where m.id = r.id and m.school_id = ${schoolId} and m.kind = ${kind}::app.member_kind`);
  }

  const created = plan.creates.length === 0 ? [] : await tx.execute<{ id: string; cpf_digest: string }>(sql`
    insert into app.members (school_id, kind, full_name, cpf_digest, cpf_ciphertext, birth_date, email, phone, valid_until)
    select ${schoolId}, ${kind}::app.member_kind, r.full_name, r.digest, r.sealed, r.birth_date::date, r.email, r.phone, r.valid_until::date
      from jsonb_to_recordset(${json(plan.creates.map((c) => ({
        line: c.line, digest: c.digest, sealed: sealed.get(c.digest), full_name: c.input.fullName, birth_date: c.input.birthDate,
        email: c.input.email, phone: c.input.phone, valid_until: c.input.kind === "student" ? (c.input.validUntil ?? c.createValidUntil ?? null) : null,
      })))}) as r(line int, digest text, sealed text, full_name text, birth_date text, email text, phone text, valid_until text)
     order by r.line
    returning id, cpf_digest`);
  const createdId = new Map(created.map((c) => [c.cpf_digest, c.id]));

  const details = [
    ...plan.creates.map((c) => ({ id: createdId.get(c.digest)!, v: c.input, source: "import" })),
    ...[...plan.updates, ...plan.suspendedUpdates].map((c) => ({ id: c.id, v: c.values, source: "import" })),
  ].map(({ id, v, source }) => ({
    member_id: id, source,
    enrollment_code: "enrollmentCode" in v ? v.enrollmentCode : null, course: "course" in v ? v.course : null, class_group: "classGroup" in v ? v.classGroup : null,
    job_title: "jobTitle" in v ? v.jobTitle : null, department: "department" in v ? v.department : null,
  }));
  if (details.length > 0 && kind === "student") {
    await tx.execute(sql`insert into app.student_details (member_id, school_id, enrollment_code, course, class_group, source)
      select r.member_id, ${schoolId}, r.enrollment_code, r.course, r.class_group, r.source::app.record_source
        from jsonb_to_recordset(${json(details)}) as r(member_id uuid, enrollment_code text, course text, class_group text, source text)
      on conflict (member_id) do update set enrollment_code = excluded.enrollment_code, course = excluded.course, class_group = excluded.class_group`);
  } else if (details.length > 0) {
    await tx.execute(sql`insert into app.employee_details (member_id, school_id, job_title, department, source)
      select r.member_id, ${schoolId}, r.job_title, r.department, r.source::app.record_source
        from jsonb_to_recordset(${json(details)}) as r(member_id uuid, job_title text, department text, source text)
      on conflict (member_id) do update set job_title = excluded.job_title, department = excluded.department`);
  }

  const [job] = await tx.execute<{ id: string }>(sql`
    insert into app.import_jobs (school_id, kind, mode, status, filename, total, created, updated, reactivated, unchanged, closed, suspended, failed, created_by)
    values (${schoolId}, ${kind}::app.import_kind, ${meta.mode}::app.import_mode, 'applied', ${meta.filename}, ${plan.total}, ${plan.creates.length},
            ${plan.updates.length + plan.suspendedUpdates.length}, 0, ${plan.unchanged}, ${plan.closed}, ${plan.suspensions.length}, ${failedLines(plan.errors)}, ${accountId})
    returning id`);
  if (!job) throw new Error("import job insert returned no row");
  if (plan.errors.length > 0) {
    await tx.execute(sql`insert into app.import_job_errors (job_id, line, field, message)
      select ${job.id}, r.line, r.field, r.message
        from jsonb_to_recordset(${json(plan.errors.map((e) => ({ line: e.line, field: e.field?.slice(0, 60) ?? null, message: e.message.slice(0, 300) })))})
             as r(line int, field text, message text)`);
  }
  await tx.execute(sql`select app.write_audit('member.import', 'import_job', ${job.id}::uuid, ${schoolId}::uuid, null, null,
    ${JSON.stringify({ kind, mode: meta.mode, total: plan.total, created: plan.creates.length, updated: plan.updates.length, suspended_updated: plan.suspendedUpdates.length, suspended_kept: plan.suspendedInFile.length, suspended: plan.suspensions.length, failed: failedLines(plan.errors), warnings: plan.warnings.length })}::text::jsonb, null)`);
  return job.id;
}
