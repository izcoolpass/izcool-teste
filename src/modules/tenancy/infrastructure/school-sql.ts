import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { CreateSchoolInput } from "../domain/school";
import { grantRoleSql } from "./role-grant-sql";
import { inviteToRoleSql, viaInvitation } from "./role-invitation-sql";
import { findInvitedAdmin, maskEmail, replaceInvitedEmailSql, schoolScope } from "./invite-scope-sql";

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
  // D175: an existing active account is invited and holds the role only after accepting.
  if (viaInvitation(coordinator)) await inviteToRoleSql(tx, "school", school.id, coordinator.accountId, actorAccountId);
  else await grantRoleSql(tx, "school", school.id, coordinator.accountId, actorAccountId);
  if (coordinator.needsInvite) {
    await tx.execute(sql`insert into app.outbox (topic, payload, dedupe_key) values ('auth.invite',
      ${JSON.stringify({ account_id: coordinator.accountId, email: input.coordinatorEmail, full_name: input.coordinatorName })}::text::jsonb,
      ${`invite:${coordinator.accountId}:${school.id}`})`);
  }
  await tx.execute(sql`select app.write_audit('school.create', 'school', ${school.id}::uuid, ${school.id}::uuid, null, null,
    ${JSON.stringify({ kind: input.kind, name: input.name, slug: input.slug, plan: input.planId, prefix: input.memberCodePrefix, coordinator: coordinator.accountId })}::text::jsonb, null)`);
  return { schoolId: school.id };
}

/** D113 — see `findInvitedAdmin`; the coordinator of one school. */
export const findInvitedCoordinator = (tx: SqlExecutor, schoolId: string, accountId: string, lock = false) => findInvitedAdmin(tx, schoolScope(schoolId), accountId, lock);

/** D113 inside the caller's transaction; audit `school.coordinator_email`. */
export const replaceCoordinatorEmailSql = (tx: SqlExecutor, schoolId: string, accountId: string, email: string) => replaceInvitedEmailSql(tx, schoolScope(schoolId), accountId, email);

export { maskEmail };
