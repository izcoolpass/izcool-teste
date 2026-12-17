import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { StatusOutcome } from "../application/ports";
import { canTransition, type MemberInput, type MemberStatus, type RegistrableKind } from "../domain/member";

/**
 * Membership writes inside the caller's transaction, which runs as the actor's own session: RLS
 * (`managed_school_ids`) and the column grants re-check every statement. The explicit `school_id`
 * filters are the application-level ownership check on top (IDOR guard).
 */

/** US3.1 / US3.2: the member row, its kind details and the `member.create` audit. No PII in the audit. */
export async function insertMemberSql(tx: SqlExecutor, schoolId: string, input: MemberInput, cpf: { digest: string; sealed: string }): Promise<{ memberId: string }> {
  const validUntil = input.kind === "student" ? input.validUntil : null;
  const [member] = await tx.execute<{ id: string; member_code: string }>(sql`
    insert into app.members (school_id, kind, full_name, cpf_digest, cpf_ciphertext, birth_date, email, phone, valid_until)
    values (${schoolId}, ${input.kind}::app.member_kind, ${input.fullName}, ${cpf.digest}, ${cpf.sealed}, ${input.birthDate}::date,
            ${input.email}, ${input.phone}, ${validUntil}::date)
    returning id, member_code`);
  if (!member) throw new Error("member insert returned no row");
  if (input.kind === "student") {
    await tx.execute(sql`insert into app.student_details (member_id, school_id, enrollment_code, course, class_group)
      values (${member.id}, ${schoolId}, ${input.enrollmentCode}, ${input.course}, ${input.classGroup})`);
  } else {
    await tx.execute(sql`insert into app.employee_details (member_id, school_id, job_title, department)
      values (${member.id}, ${schoolId}, ${input.jobTitle}, ${input.department})`);
  }
  await tx.execute(sql`select app.write_audit('member.create', 'member', ${member.id}::uuid, ${schoolId}::uuid, null, null,
    ${JSON.stringify({ kind: input.kind, member_code: member.member_code })}::text::jsonb, null)`);
  return { memberId: member.id };
}

/** Locked read → domain transition check → update → `member.status` audit with the reason. */
export async function setMemberStatusSql(tx: SqlExecutor, schoolId: string, memberId: string, status: MemberStatus, reason: string): Promise<Exclude<StatusOutcome, "member_limit">> {
  const [current] = await tx.execute<{ status: MemberStatus; kind: RegistrableKind | "dependent"; own: boolean }>(sql`
    select status, kind, id in (select app.my_household_member_ids()) as own
      from app.members where id = ${memberId} and school_id = ${schoolId} for update`);
  if (!current || current.kind === "dependent") return "not_found";
  if (current.own) return "own_card";
  if (!canTransition(current.kind, current.status, status)) return "invalid_transition";
  const updated = await tx.execute(sql`update app.members set status = ${status}::app.member_status
    where id = ${memberId} and school_id = ${schoolId} returning id`);
  if (updated.length === 0) return "not_found";
  await tx.execute(sql`select app.write_audit('member.status', 'member', ${memberId}::uuid, ${schoolId}::uuid, null,
    ${JSON.stringify({ status: current.status })}::text::jsonb, ${JSON.stringify({ status })}::text::jsonb, ${reason})`);
  return "ok";
}

/** The sealed CPF of one card in this school, with the `member.cpf_reveal` audit in the same transaction. */
export async function revealCpfSql(tx: SqlExecutor, schoolId: string, memberId: string): Promise<string | null> {
  const [row] = await tx.execute<{ cpf_ciphertext: string }>(sql`
    select cpf_ciphertext from app.members where id = ${memberId} and school_id = ${schoolId}`);
  if (!row) return null;
  await tx.execute(sql`select app.write_audit('member.cpf_reveal', 'member', ${memberId}::uuid, ${schoolId}::uuid, null, null, null, null)`);
  return row.cpf_ciphertext;
}

/** The login e-mail of the account behind one card of this school, with the `member.email_reveal` audit in the same transaction. */
export async function revealEmailSql(tx: SqlExecutor, schoolId: string, memberId: string): Promise<string | null> {
  const [row] = await tx.execute<{ email: string }>(sql`
    select a.email::text as email from app.members m join app.accounts a on a.id = m.account_id
     where m.id = ${memberId} and m.school_id = ${schoolId}`);
  if (!row) return null;
  await tx.execute(sql`select app.write_audit('member.email_reveal', 'member', ${memberId}::uuid, ${schoolId}::uuid, null, null, null, null)`);
  return row.email;
}

/** The Postgres error behind a failed statement. Drizzle wraps driver errors (DrizzleQueryError); the cause is the real one. */
export function pgErrorOf(error: unknown): { code?: string; hint?: string; constraint_name?: string } {
  return ((error as { cause?: unknown })?.cause ?? error) as { code?: string; hint?: string; constraint_name?: string };
}

/** Postgres error → the outcome it means for membership writes, or null when it is unexpected. */
export function membershipErrorOf(error: unknown): { conflicts: Record<string, string[]> } | "member_limit" | null {
  const e = pgErrorOf(error);
  if (e.code === "P0001" && e.hint === "member_limit_reached") return "member_limit";
  if (e.code !== "23505") return null;
  if (e.constraint_name === "members_school_cpf_key") return { conflicts: { cpf: ["Este CPF já tem carteirinha aqui."] } };
  if (e.constraint_name === "members_school_email_key") return { conflicts: { email: ["Este e-mail já é usado por outro membro."] } };
  return null;
}
