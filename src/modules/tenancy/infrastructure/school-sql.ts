import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { CreateSchoolInput } from "../domain/school";

/**
 * US1.1 inside the caller's transaction: school (member_limit copied from the plan) + settings,
 * the coordinator's account when new, the school_admin assignment, the invite in the outbox and the
 * `school.create` audit row. All or nothing.
 */
export async function insertSchoolWithCoordinator(
  tx: SqlExecutor,
  input: CreateSchoolInput,
  coordinator: { accountId: string; isNew: boolean; needsInvite: boolean },
  actorAccountId: string,
): Promise<{ schoolId: string }> {
  const [school] = await tx.execute<{ id: string }>(sql`
    insert into app.schools (kind, network_id, plan_id, name, slug, city, state, member_code_prefix, member_limit, status)
    select ${input.kind}::app.client_kind, ${input.networkId}::uuid, p.id, ${input.name}, ${input.slug}, ${input.city}, ${input.state}, ${input.memberCodePrefix}, p.max_members, 'trial'
      from app.plans p where p.id = ${input.planId}
    returning id`);
  if (!school) throw new Error("plan disappeared during school creation");
  await tx.execute(sql`insert into app.school_settings (school_id, whatsapp_number) values (${school.id}, ${input.whatsapp})`);
  if (coordinator.isNew) {
    await tx.execute(sql`insert into app.accounts (id, full_name, email, status)
      values (${coordinator.accountId}, ${input.coordinatorName}, ${input.coordinatorEmail}, 'invited') on conflict (id) do nothing`);
  }
  await tx.execute(sql`insert into app.role_assignments (account_id, role, school_id, granted_by)
    values (${coordinator.accountId}, 'school_admin', ${school.id}, ${actorAccountId})`);
  if (coordinator.needsInvite) {
    await tx.execute(sql`insert into app.outbox (topic, payload, dedupe_key) values ('auth.invite',
      ${JSON.stringify({ account_id: coordinator.accountId, email: input.coordinatorEmail, full_name: input.coordinatorName })}::text::jsonb,
      ${`invite:${coordinator.accountId}:${school.id}`})`);
  }
  await tx.execute(sql`select app.write_audit('school.create', 'school', ${school.id}::uuid, ${school.id}::uuid, null, null,
    ${JSON.stringify({ kind: input.kind, name: input.name, slug: input.slug, plan: input.planId, prefix: input.memberCodePrefix, coordinator: coordinator.accountId })}::text::jsonb, null)`);
  return { schoolId: school.id };
}

/**
 * D113 — an invited coordinator (active school_admin assignment, account never activated) of this
 * school, plus how many OTHER active roles (or member cards) the account holds. `lock` takes the account row.
 */
export async function findInvitedCoordinator(
  tx: SqlExecutor,
  schoolId: string,
  accountId: string,
  lock = false,
): Promise<{ email: string; fullName: string; otherRoles: number } | null> {
  const [row] = await tx.execute<{ email: string; full_name: string; other_roles: number }>(sql`
    select a.email::text as email, a.full_name,
           (select count(*)::int from app.role_assignments o
             where o.account_id = a.id and o.status = 'active' and (o.school_id is distinct from ${schoolId}::uuid or o.role <> 'school_admin'))
           + (select count(*)::int from app.members m where m.account_id = a.id) as other_roles
      from app.accounts a
      join app.role_assignments ra on ra.account_id = a.id and ra.school_id = ${schoolId}::uuid and ra.role = 'school_admin' and ra.status = 'active'
     where a.id = ${accountId}::uuid and a.status = 'invited'
     ${lock ? sql`for update of a` : sql``}`);
  return row ? { email: row.email, fullName: row.full_name, otherRoles: row.other_roles } : null;
}

/**
 * D113 inside the caller's transaction: new email on the account, pending invites to the old address
 * retired, a new invite queued and the `school.coordinator_email` audit row (emails masked).
 */
export async function replaceCoordinatorEmailSql(tx: SqlExecutor, schoolId: string, accountId: string, email: string): Promise<"ok" | "not_invited"> {
  const target = await findInvitedCoordinator(tx, schoolId, accountId, true);
  if (!target || target.otherRoles > 0) return "not_invited";
  await tx.execute(sql`update app.accounts set email = ${email} where id = ${accountId}::uuid`);
  await tx.execute(sql`update app.outbox set status = 'failed', processed_at = now(), last_error = 'Substituído: o e-mail foi corrigido.'
    where topic = 'auth.invite' and status = 'pending' and payload->>'account_id' = ${accountId}`);
  await tx.execute(sql`insert into app.outbox (topic, payload) values ('auth.invite',
    ${JSON.stringify({ account_id: accountId, email, full_name: target.fullName })}::text::jsonb)`);
  await tx.execute(sql`select app.write_audit('school.coordinator_email', 'account', ${accountId}::uuid, ${schoolId}::uuid, null,
    ${JSON.stringify({ email: maskEmail(target.email) })}::text::jsonb, ${JSON.stringify({ email: maskEmail(email) })}::text::jsonb, null)`);
  return "ok";
}

/** `pe***@gmail.com` — enough for the audit trail to tell addresses apart without storing them. */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 2)}***@${domain}`;
}
