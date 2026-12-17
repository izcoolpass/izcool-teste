import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { AdminAccount } from "../application/network-ports";
import type { CreateNetworkInput } from "../domain/network";
import { grantRoleSql } from "./role-grant-sql";
import { inviteToRoleSql, viaInvitation } from "./role-invitation-sql";

const audit = (tx: SqlExecutor, action: string, networkId: string, before: object | null, after: object | null, justification: string | null = null) =>
  tx.execute(sql`select app.write_audit(${action}, 'network', ${networkId}::uuid, null, null,
    ${before ? JSON.stringify(before) : null}::text::jsonb, ${after ? JSON.stringify(after) : null}::text::jsonb, ${justification})`);

/** The administrator's account when new, plus (when needed) an invite in the outbox; `dedupeKey` only for the first invite. */
export async function ensureAdminAccount(tx: SqlExecutor, admin: AdminAccount, who: { name: string; email: string }, dedupeKey: string | null): Promise<void> {
  if (admin.isNew) {
    await tx.execute(sql`insert into app.accounts (id, full_name, email, status)
      values (${admin.accountId}, ${who.name}, ${who.email}, 'invited') on conflict (id) do nothing`);
  }
  if (admin.needsInvite) {
    // D114: one pending invite at a time; an older one (e.g. as a school coordinator) is replaced.
    await tx.execute(sql`update app.outbox set status = 'failed', processed_at = now(), last_error = 'Substituído por um novo envio.'
      where topic = 'auth.invite' and status = 'pending' and payload->>'account_id' = ${admin.accountId}`);
    await tx.execute(sql`insert into app.outbox (topic, payload, dedupe_key) values ('auth.invite',
      ${JSON.stringify({ account_id: admin.accountId, email: who.email, full_name: who.name })}::text::jsonb, ${dedupeKey})`);
  }
}

/** D146 inside the caller's transaction: network, administrator account, assignment, invite and `network.create` audit. */
export async function insertNetworkWithAdmin(tx: SqlExecutor, input: CreateNetworkInput, admin: AdminAccount, actorAccountId: string): Promise<{ networkId: string }> {
  const [network] = await tx.execute<{ id: string }>(sql`insert into app.networks (name, slug) values (${input.name}, ${input.slug}) returning id`);
  if (!network) throw new Error("network insert returned no row");
  await ensureAdminAccount(tx, admin, { name: input.adminName, email: input.adminEmail }, `invite:${admin.accountId}:${network.id}`);
  // D175: an existing active account is invited and holds the role only after accepting.
  if (viaInvitation(admin)) await inviteToRoleSql(tx, "network", network.id, admin.accountId, actorAccountId);
  else await grantRoleSql(tx, "network", network.id, admin.accountId, actorAccountId);
  await audit(tx, "network.create", network.id, null, { name: input.name, slug: input.slug, admin: admin.accountId });
  return { networkId: network.id };
}

/** Locks the network row: concurrent admin changes of one network are serialized (last-admin rule). */
async function lockNetwork(tx: SqlExecutor, networkId: string): Promise<boolean> {
  const rows = await tx.execute(sql`select 1 from app.networks where id = ${networkId}::uuid for update`);
  return rows.length > 0;
}

export async function addNetworkAdminSql(tx: SqlExecutor, networkId: string, who: { adminName: string; adminEmail: string }, admin: AdminAccount, actorAccountId: string): Promise<"ok" | "not_found" | "already_admin" | "already_invited"> {
  if (!(await lockNetwork(tx, networkId))) return "not_found";
  const [existing] = await tx.execute<{ id: string; status: string }>(sql`
    select id, status::text as status from app.role_assignments where account_id = ${admin.accountId}::uuid and role = 'network_admin' and network_id = ${networkId}::uuid`);
  if (existing?.status === "active") return "already_admin";
  // D175: an existing active account is invited and holds the role only after accepting.
  if (viaInvitation(admin)) {
    const invited = await inviteToRoleSql(tx, "network", networkId, admin.accountId, actorAccountId);
    return invited === "already_invited" ? invited : "ok";
  }
  await ensureAdminAccount(tx, admin, { name: who.adminName, email: who.adminEmail }, null);
  // The unique scope index also covers revoked rows: a returning administrator gets the old row back.
  await grantRoleSql(tx, "network", networkId, admin.accountId, actorAccountId);
  await audit(tx, "network.admin_add", networkId, null, { accountId: admin.accountId });
  return "ok";
}

export async function removeNetworkAdminSql(tx: SqlExecutor, networkId: string, accountId: string, reason: string): Promise<"ok" | "not_admin" | "last_admin"> {
  if (!(await lockNetwork(tx, networkId))) return "not_admin";
  const active = await tx.execute<{ account_id: string; usable: boolean }>(sql`
    select ra.account_id, a.status <> 'suspended' as usable from app.role_assignments ra join app.accounts a on a.id = ra.account_id
     where ra.role = 'network_admin' and ra.network_id = ${networkId}::uuid and ra.status = 'active'`);
  if (!active.some((r) => r.account_id === accountId)) return "not_admin";
  // The network keeps at least one administrator who can log in (a suspended account does not count).
  if (!active.some((r) => r.account_id !== accountId && r.usable)) return "last_admin";
  await tx.execute(sql`update app.role_assignments set status = 'revoked'
    where account_id = ${accountId}::uuid and role = 'network_admin' and network_id = ${networkId}::uuid and status = 'active'`);
  // An invite still waiting for someone who now holds no role must not go out.
  await tx.execute(sql`update app.outbox set status = 'failed', processed_at = now(), last_error = 'Cancelado: o acesso foi removido.'
    where topic = 'auth.invite' and status = 'pending' and payload->>'account_id' = ${accountId}
      and not exists (select 1 from app.role_assignments where account_id = ${accountId}::uuid and status = 'active')
      and not exists (select 1 from app.members where account_id = ${accountId}::uuid)`);
  await audit(tx, "network.admin_remove", networkId, { accountId }, null, reason);
  return "ok";
}

export async function renameNetworkSql(tx: SqlExecutor, networkId: string, name: string, reason: string): Promise<"ok" | "not_found" | "unchanged"> {
  const [current] = await tx.execute<{ name: string }>(sql`select name from app.networks where id = ${networkId}::uuid for update`);
  if (!current) return "not_found";
  if (current.name === name) return "unchanged";
  await tx.execute(sql`update app.networks set name = ${name}, updated_at = now() where id = ${networkId}::uuid`);
  await audit(tx, "network.rename", networkId, { name: current.name }, { name }, reason);
  return "ok";
}
