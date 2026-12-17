import "server-only";
import { sql } from "drizzle-orm";
import { inviteToRoleSql, viaInvitation } from "@/modules/tenancy";
import { executorOf, type SqlExecutor } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { InviteStore, SchoolCoordinator } from "../application/ports";
import type { InviteStoreInput } from "../domain/invite";

/**
 * A school inviting a store writes the store's account, partner row and owner role — no session may
 * create accounts — so it runs on the privileged connection. Authorization and the rate limits
 * happened in the use case; the coordinator is recorded as the author of every row and of the audit.
 */

const context = (school: SchoolCoordinator, purpose: string) => ({ actorAccountId: school.accountId, requestIp: school.requestIp ?? undefined, purpose });

const json = (value: object) => sql`${JSON.stringify(value)}::text::jsonb`;

/** New store: partner (ACTIVE: the school vouches for it, D102), owner account when new, owner role, ACTIVE parceria, invite. D175: an owner whose account is already active gets the role only after accepting. */
export async function insertStoreWithOwner(
  tx: SqlExecutor,
  input: InviteStoreInput,
  owner: { accountId: string; isNew: boolean; needsInvite: boolean },
  school: SchoolCoordinator,
): Promise<"ok" | "category_not_found"> {
  const [partner] = await tx.execute<{ id: string }>(sql`
    insert into app.partners (trade_name, category_id, status)
    select ${input.tradeName}, c.id, 'active' from app.partner_categories c where c.id = ${input.categoryId}
    returning id`);
  if (!partner) return "category_not_found";
  if (owner.isNew) {
    await tx.execute(sql`insert into app.accounts (id, full_name, email, status)
      values (${owner.accountId}, ${input.tradeName}, ${input.ownerEmail}, 'invited') on conflict (id) do nothing`);
  }
  const invited = viaInvitation(owner);
  if (!invited) {
    await tx.execute(sql`insert into app.role_assignments (account_id, role, partner_id, granted_by)
      values (${owner.accountId}, 'partner_owner', ${partner.id}, ${school.accountId})`);
  }
  const [partnership] = await tx.execute<{ id: string }>(sql`
    insert into app.partnerships (school_id, partner_id, status, invited_by, started_at)
    values (${school.schoolId}, ${partner.id}, 'active', ${school.accountId}, now()) returning id`);
  // After the parceria: the audit needs the store inside the school's scope.
  if (invited) await inviteToRoleSql(tx, "partner", partner.id, owner.accountId, school.accountId);
  if (owner.needsInvite) {
    await tx.execute(sql`insert into app.outbox (topic, payload, dedupe_key) values ('auth.invite',
      ${json({ account_id: owner.accountId, email: input.ownerEmail, full_name: input.tradeName })},
      ${`invite:${owner.accountId}:${partner.id}`})`);
  }
  await tx.execute(sql`select app.write_audit('partner.invite', 'partnership', ${partnership?.id ?? null}::uuid, ${school.schoolId}::uuid, ${partner.id}::uuid, null,
    ${json({ trade_name: input.tradeName, category: input.categoryId, owner: owner.accountId, new_store: true })}, null)`);
  return "ok";
}

/** Existing store: a PENDING parceria it must accept (V04). An ended one is reopened as pending; any other state stays as it is. */
export async function inviteExistingStoreSql(tx: SqlExecutor, partnerId: string, school: SchoolCoordinator): Promise<"ok" | "unchanged" | "partner_unavailable"> {
  const [partner] = await tx.execute<{ status: string }>(sql`select status::text as status from app.partners where id = ${partnerId} for share`);
  if (!partner || partner.status === "blocked") return "partner_unavailable";
  const [current] = await tx.execute<{ id: string; status: string }>(sql`
    select id, status::text as status from app.partnerships where school_id = ${school.schoolId} and partner_id = ${partnerId} for update`);
  if (current && current.status !== "ended") return "unchanged";
  let partnershipId = current?.id;
  if (current) {
    await tx.execute(sql`update app.partnerships set status = 'pending', invited_by = ${school.accountId} where id = ${current.id}`);
  } else {
    const [created] = await tx.execute<{ id: string }>(sql`
      insert into app.partnerships (school_id, partner_id, status, invited_by) values (${school.schoolId}, ${partnerId}, 'pending', ${school.accountId}) returning id`);
    partnershipId = created?.id;
  }
  await tx.execute(sql`select app.write_audit('partner.invite', 'partnership', ${partnershipId ?? null}::uuid, ${school.schoolId}::uuid, ${partnerId}::uuid, null,
    ${json({ new_store: false, reopened: Boolean(current) })}, null)`);
  return "ok";
}

/** The account behind an e-mail and the stores it answers for (D175: also the ones waiting for its acceptance). */
export async function ownerLookupSql(tx: SqlExecutor, email: string): Promise<Awaited<ReturnType<InviteStore["ownerLookup"]>>> {
  const [row] = await tx.execute<{ id: string; status: "invited" | "active" | "suspended"; partner_ids: string[]; other_roles: boolean }>(sql`
    select a.id, a.status::text as status,
           -- D175: a store waiting for this person's acceptance counts, or a second school would create it twice.
           array(select ra.partner_id from app.role_assignments ra
                  where ra.account_id = a.id and ra.role = 'partner_owner' and ra.status = 'active'
                 union
                 select ri.partner_id from app.role_invitations ri
                  where ri.account_id = a.id and ri.role = 'partner_owner' and ri.status = 'pending') as partner_ids,
           (exists (select 1 from app.role_assignments ra where ra.account_id = a.id and ra.status = 'active' and ra.role <> 'partner_owner')
            or exists (select 1 from app.members m where m.account_id = a.id)) as other_roles
      from app.accounts a where a.email_canonical = app_private.canonical_email(${email}::text)`);
  return row ? { accountId: row.id, status: row.status, partnerIds: row.partner_ids, otherRoles: row.other_roles } : null;
}

export const privilegedInviteStore: InviteStore = {
  ownerLookup: (email) => withSystemTransaction({ actorAccountId: null, purpose: "partner invite: owner lookup" }, (tx) => ownerLookupSql(executorOf(tx), email)),

  inviteNew: (input, owner, school) => withSystemTransaction(context(school, "partner invite: new store"), (tx) => insertStoreWithOwner(executorOf(tx), input, owner, school)),

  inviteExisting: (partnerId, school) => withSystemTransaction(context(school, "partner invite: existing store"), (tx) => inviteExistingStoreSql(executorOf(tx), partnerId, school)),
};
