import { sql } from "drizzle-orm";
import { ROLE_INVITATION_LABEL, SCOPE_OF_ROLE, type InvitationRole, type InvitationScope } from "../domain/role-invitation";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { AdminAccount } from "../application/network-ports";
import { grantRoleSql, lockScope, ROLE_SCOPE } from "./role-grant-sql";

/**
 * D175 — role invitations inside the caller's transaction. Lock order is always: the scope row
 * FOR UPDATE, then the invitation row (accepting locks the account before both). Time is compared in SQL (`now()`), never in JS.
 */

/** An existing ACTIVE account is invited and decides at /convites; new and 'invited' accounts keep the activation-mail flow. */
export const viaInvitation = (admin: AdminAccount): boolean => !admin.isNew && !admin.needsInvite;

type Facts = { role: InvitationRole; network_id: string | null; school_id: string | null; partner_id: string | null };
const scopeOf = (f: Facts): { scope: InvitationScope; scopeId: string } => {
  const scope = SCOPE_OF_ROLE[f.role];
  return { scope, scopeId: (scope === "network" ? f.network_id : scope === "school" ? f.school_id : f.partner_id) as string };
};

/** `withScope`: the audit row carries the school/store id; that needs the ACTOR to be inside the scope (not true for a decline). */
async function audit(tx: SqlExecutor, scope: InvitationScope, scopeId: string, suffix: string, accountId: string, withScope = true): Promise<void> {
  await tx.execute(sql`select app.write_audit(${`${ROLE_SCOPE[scope].prefix}_${suffix}`}, ${scope}, ${scopeId}::uuid,
    ${withScope && scope === "school" ? scopeId : null}::uuid, ${withScope && scope === "partner" ? scopeId : null}::uuid, null,
    ${JSON.stringify({ accountId })}::text::jsonb, null)`);
}

/** The invitation's role, scope name and kind, and the account's e-mail: what the mail and the use case answer need. */
export async function invitationFacts(tx: SqlExecutor, invitationId: string) {
  const [row] = await tx.execute<{ role: InvitationRole; email: string; scope_name: string; kind: "school" | "company" | null; deadline: string }>(sql`
    select i.role::text as role, a.email::text as email, coalesce(n.name, s.name, p.trade_name) as scope_name, s.kind::text as kind,
           to_char(i.expires_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') as deadline
      from app.role_invitations i
      join app.accounts a on a.id = i.account_id
      left join app.networks n on n.id = i.network_id
      left join app.schools s on s.id = i.school_id
      left join app.partners p on p.id = i.partner_id
     where i.id = ${invitationId}::uuid`);
  if (!row) throw new Error("invitation disappeared");
  return row;
}

/** A mail of this invitation still waiting in the queue does not go out. */
const retireMail = (tx: SqlExecutor, invitationId: string, why: string) =>
  tx.execute(sql`update app.outbox set status = 'failed', processed_at = now(), last_error = ${why}
    where topic = 'email.notice' and status = 'pending' and payload->>'kind' = 'role_invitation' and payload->'data'->>'invitationId' = ${invitationId}`);

/** Retires a still-pending older mail of this invitation, then queues one to the account's CURRENT e-mail (no token: signing in is the proof). */
async function queueMail(tx: SqlExecutor, invitationId: string): Promise<void> {
  const f = await invitationFacts(tx, invitationId);
  await retireMail(tx, invitationId, "Substituído por um novo envio.");
  const data = { invitationId, access: ROLE_INVITATION_LABEL(f.role, f.kind), scopeName: f.scope_name, deadline: f.deadline };
  await tx.execute(sql`insert into app.outbox (topic, payload) values ('email.notice',
    ${JSON.stringify({ kind: "role_invitation", to: f.email, data })}::text::jsonb)`);
}

/** Creates the pending invitation and queues the mail. "already_invited": a pending one exists (expired too: resend or cancel it). */
export async function inviteToRoleSql(tx: SqlExecutor, scope: InvitationScope, scopeId: string, accountId: string, invitedBy: string): Promise<"ok" | "not_found" | "already_invited"> {
  const s = ROLE_SCOPE[scope];
  if (!(await lockScope(tx, scope, scopeId))) return "not_found";
  const pending = await tx.execute(sql`select 1 from app.role_invitations
    where account_id = ${accountId}::uuid and role = ${s.role}::app.app_role and ${s.column} = ${scopeId}::uuid and status = 'pending' for update`);
  if (pending.length > 0) return "already_invited";
  const [row] = await tx.execute<{ id: string }>(sql`insert into app.role_invitations (account_id, role, ${s.column}, invited_by)
    values (${accountId}::uuid, ${s.role}::app.app_role, ${scopeId}::uuid, ${invitedBy}::uuid) returning id`);
  await queueMail(tx, row!.id);
  await audit(tx, scope, scopeId, "invite", accountId);
  return "ok";
}

/** Reads the invitation of this account (nothing locked yet) to learn its scope, so the scope row can be locked first. */
async function ownScope(tx: SqlExecutor, invitationId: string, accountId: string) {
  const [row] = await tx.execute<Facts>(sql`select role::text as role, network_id, school_id, partner_id from app.role_invitations where id = ${invitationId}::uuid and account_id = ${accountId}::uuid`);
  return row ? scopeOf(row) : null;
}

/** The pending invitation of this account, locked after its scope: live (deadline not passed) and whether the account is active. */
async function lockOwnPending(tx: SqlExecutor, invitationId: string, accountId: string) {
  const [row] = await tx.execute<{ invited_by: string | null; live: boolean; active: boolean }>(sql`
    select i.invited_by, i.expires_at > now() as live, a.status = 'active' as active
      from app.role_invitations i join app.accounts a on a.id = i.account_id
     where i.id = ${invitationId}::uuid and i.account_id = ${accountId}::uuid and i.status = 'pending' for update of i`);
  return row ?? null;
}

const decide = (tx: SqlExecutor, invitationId: string, status: "accepted" | "declined" | "revoked") =>
  tx.execute(sql`update app.role_invitations set status = ${status}, decided_at = now() where id = ${invitationId}::uuid`);

/** The invited person accepts: the role is granted (a revoked one comes back) and the audit is written AFTER the grant (it needs the actor inside the scope). */
export async function acceptRoleInvitationSql(tx: SqlExecutor, invitationId: string, accountId: string): Promise<"ok" | "not_found" | "expired"> {
  // The account before the scope, as in a closure (D163) or a suspension: neither can slip in between the check and the grant.
  await tx.execute(sql`select 1 from app.accounts where id = ${accountId}::uuid for share`);
  const target = await ownScope(tx, invitationId, accountId);
  if (!target || !(await lockScope(tx, target.scope, target.scopeId))) return "not_found";
  const inv = await lockOwnPending(tx, invitationId, accountId);
  if (!inv || !inv.active) return "not_found";
  if (!inv.live) return "expired";
  await grantRoleSql(tx, target.scope, target.scopeId, accountId, inv.invited_by);
  await decide(tx, invitationId, "accepted");
  await audit(tx, target.scope, target.scopeId, "accept", accountId);
  return "ok";
}

/** The invited person declines (an expired invitation too). The audit carries no school/store id: the actor holds no role there. */
export async function declineRoleInvitationSql(tx: SqlExecutor, invitationId: string, accountId: string): Promise<"ok" | "not_found"> {
  const target = await ownScope(tx, invitationId, accountId);
  if (!target || !(await lockScope(tx, target.scope, target.scopeId))) return "not_found";
  if (!(await lockOwnPending(tx, invitationId, accountId))) return "not_found";
  await decide(tx, invitationId, "declined");
  await audit(tx, target.scope, target.scopeId, "decline", accountId, false);
  return "ok";
}

/** Super admin: a pending invitation (expired too) gets seven more days and a new mail; the older pending mail is retired. */
export async function resendRoleInvitationSql(tx: SqlExecutor, invitationId: string): Promise<"queued" | "not_pending"> {
  const [row] = await tx.execute<Facts & { account_id: string }>(sql`select role::text as role, network_id, school_id, partner_id, account_id from app.role_invitations where id = ${invitationId}::uuid`);
  if (!row) return "not_pending";
  const { scope, scopeId } = scopeOf(row);
  if (!(await lockScope(tx, scope, scopeId))) return "not_pending";
  const locked = await tx.execute(sql`update app.role_invitations set expires_at = now() + interval '7 days'
    where id = ${invitationId}::uuid and status = 'pending' returning id`);
  if (locked.length === 0) return "not_pending";
  await queueMail(tx, invitationId);
  await audit(tx, scope, scopeId, "invite_resend", row.account_id);
  return "queued";
}

/**
 * Super admin takes an invitation back. A pending invitation is revoked; otherwise, an account that
 * never activated and holds the role loses it and its activation mail is retired when nothing else
 * needs it (even for a network's only administrator). An active account is never touched.
 */
export async function revokeInviteSql(tx: SqlExecutor, scope: InvitationScope, scopeId: string, accountId: string): Promise<"ok" | "not_pending"> {
  const s = ROLE_SCOPE[scope];
  if (!(await lockScope(tx, scope, scopeId))) return "not_pending";
  const [pending] = await tx.execute<{ id: string }>(sql`select id from app.role_invitations
    where account_id = ${accountId}::uuid and role = ${s.role}::app.app_role and ${s.column} = ${scopeId}::uuid and status = 'pending' for update`);
  if (pending) {
    await decide(tx, pending.id, "revoked");
    await retireMail(tx, pending.id, "Cancelado: o convite foi cancelado.");
    await audit(tx, scope, scopeId, "invite_revoke", accountId);
    return "ok";
  }
  const revoked = await tx.execute(sql`update app.role_assignments ra set status = 'revoked'
    from app.accounts a
    where a.id = ra.account_id and a.status = 'invited' and ra.account_id = ${accountId}::uuid and ra.role = ${s.role}::app.app_role
      and ra.${s.column} = ${scopeId}::uuid and ra.status = 'active' returning ra.id`);
  if (revoked.length === 0) return "not_pending";
  // The activation mail still waiting goes only when no other active role, card, guardian link or dependent link needs it.
  await tx.execute(sql`update app.outbox set status = 'failed', processed_at = now(), last_error = 'Cancelado: o acesso foi removido.'
    where topic = 'auth.invite' and status = 'pending' and payload->>'account_id' = ${accountId}
      and not exists (select 1 from app.role_assignments where account_id = ${accountId}::uuid and status = 'active')
      and not exists (select 1 from app.members where account_id = ${accountId}::uuid)
      and not exists (select 1 from app.guardianships where guardian_account_id = ${accountId}::uuid and status <> 'revoked')`);
  await audit(tx, scope, scopeId, "invite_revoke", accountId);
  return "ok";
}
