import { sql, type SQL } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";

/** Whose invited administrator: the coordinator of a school or the administrator of a network. */
export type InviteScope = { kind: "school" | "network"; id: string };

export const schoolScope = (id: string): InviteScope => ({ kind: "school", id });
export const networkScope = (id: string): InviteScope => ({ kind: "network", id });

// Closed set: the column and role never come from user input.
const COLUMN = { school: "school_id", network: "network_id" } as const;
const ROLE = { school: "school_admin", network: "network_admin" } as const;

/** `alias.<scope column> = id and alias.role = <admin role>` — the assignment this scope's admin holds. */
const holds = (scope: InviteScope, alias: string): SQL =>
  sql`${sql.raw(`${alias}.${COLUMN[scope.kind]}`)} = ${scope.id}::uuid and ${sql.raw(`${alias}.role`)} = ${ROLE[scope.kind]}::app.app_role`;

/**
 * D113 — an invited administrator (active assignment in this scope, account never activated), plus how
 * many OTHER active roles (or member cards) the account holds. `lock` takes the account row.
 */
export async function findInvitedAdmin(
  tx: SqlExecutor,
  scope: InviteScope,
  accountId: string,
  lock = false,
): Promise<{ email: string; fullName: string; otherRoles: number } | null> {
  const [row] = await tx.execute<{ email: string; full_name: string; other_roles: number }>(sql`
    select a.email::text as email, a.full_name,
           (select count(*)::int from app.role_assignments o
             where o.account_id = a.id and o.status = 'active' and not coalesce(${holds(scope, "o")}, false))
           + (select count(*)::int from app.members m where m.account_id = a.id) as other_roles
      from app.accounts a
      join app.role_assignments ra on ra.account_id = a.id and ${holds(scope, "ra")} and ra.status = 'active'
     where a.id = ${accountId}::uuid and a.status = 'invited'
     ${lock ? sql`for update of a` : sql``}`);
  return row ? { email: row.email, fullName: row.full_name, otherRoles: row.other_roles } : null;
}

/** School audits keep their historical shape (entity account, school id); network audits hang on the network. */
async function auditInvite(tx: SqlExecutor, scope: InviteScope, accountId: string, action: string, before: object | null, after: object | null): Promise<void> {
  const json = (v: object | null) => (v === null ? null : JSON.stringify(v));
  if (scope.kind === "school") {
    await tx.execute(sql`select app.write_audit(${`school.${action}`}, 'account', ${accountId}::uuid, ${scope.id}::uuid, null, ${json(before)}::text::jsonb, ${json(after)}::text::jsonb, null)`);
    return;
  }
  const tagged = (v: object | null) => json({ accountId, ...(v ?? {}) });
  await tx.execute(sql`select app.write_audit(${`network.${action}`}, 'network', ${scope.id}::uuid, null, null, ${before ? tagged(before) : null}::text::jsonb, ${tagged(after)}::text::jsonb, null)`);
}

/** Retires older pending invites for the account, then queues a fresh one (one pending invite at a time). */
export async function requeueInvitedSql(tx: SqlExecutor, scope: InviteScope, accountId: string): Promise<"queued" | "not_invited"> {
  const target = await findInvitedAdmin(tx, scope, accountId);
  if (!target) return "not_invited";
  await tx.execute(sql`update app.outbox set status = 'failed', processed_at = now(), last_error = 'Substituído por um novo envio.'
    where topic = 'auth.invite' and status = 'pending' and payload->>'account_id' = ${accountId}`);
  await tx.execute(sql`insert into app.outbox (topic, payload) values ('auth.invite',
    ${JSON.stringify({ account_id: accountId, email: target.email, full_name: target.fullName })}::text::jsonb)`);
  await auditInvite(tx, scope, accountId, "invite_resend", null, null);
  return "queued";
}

/** New email on the account, pending invites to the old address retired, a new invite queued, audit with masked emails. */
export async function replaceInvitedEmailSql(tx: SqlExecutor, scope: InviteScope, accountId: string, email: string): Promise<"ok" | "not_invited"> {
  const target = await findInvitedAdmin(tx, scope, accountId, true);
  if (!target || target.otherRoles > 0) return "not_invited";
  await tx.execute(sql`update app.accounts set email = ${email} where id = ${accountId}::uuid`);
  await tx.execute(sql`update app.outbox set status = 'failed', processed_at = now(), last_error = 'Substituído: o e-mail foi corrigido.'
    where topic = 'auth.invite' and status = 'pending' and payload->>'account_id' = ${accountId}`);
  await tx.execute(sql`insert into app.outbox (topic, payload) values ('auth.invite',
    ${JSON.stringify({ account_id: accountId, email, full_name: target.fullName })}::text::jsonb)`);
  await auditInvite(tx, scope, accountId, scope.kind === "school" ? "coordinator_email" : "admin_email", { email: maskEmail(target.email) }, { email: maskEmail(email) });
  return "ok";
}

/** `pe***@gmail.com` — enough for the audit trail to tell addresses apart without storing them. */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 2)}***@${domain}`;
}
