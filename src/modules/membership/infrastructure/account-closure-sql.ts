import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { nextClosureRequestAt, type ClosureAccount, type ClosureContract, type ClosureRole } from "../domain/account-closure";
import type { ClosureOutcome, ClosureSubmission } from "../application/account-closure";

/** D161 statements. Only the privileged connection runs them. Never selects a CPF. */

const ACTION = "account.closure_requested";

interface RoleRow {
  role: ClosureRole["role"];
  network_id: string | null;
  network_name: string | null;
  school_id: string | null;
  school_name: string | null;
  client_kind: "school" | "company" | null;
  school_status: string | null;
  plan_name: string | null;
  member_limit: number | null;
  active_members: number | null;
  school_contract: { version: string; accepted_at: string } | null;
  partner_id: string | null;
  partner_name: string | null;
  partner_status: string | null;
  active_partnerships: number | null;
  partner_contract: { version: string; accepted_at: string } | null;
}

const contract = (c: { version: string; accepted_at: string } | null): ClosureContract | null => (c ? { version: c.version, acceptedAt: new Date(c.accepted_at) } : null);

function roleOf(r: RoleRow): ClosureRole {
  return {
    role: r.role,
    network: r.network_id ? { id: r.network_id, name: r.network_name ?? "" } : null,
    institution: r.school_id
      ? {
          id: r.school_id, name: r.school_name ?? "", kind: r.client_kind ?? "school", status: r.school_status ?? "", planName: r.plan_name ?? "",
          memberLimit: Number(r.member_limit ?? 0), activeMembers: Number(r.active_members ?? 0), contract: contract(r.school_contract),
        }
      : null,
    store: r.partner_id
      ? { id: r.partner_id, name: r.partner_name ?? "", status: r.partner_status ?? "", activePartnerships: Number(r.active_partnerships ?? 0), contract: contract(r.partner_contract) }
      : null,
  };
}

/** The account and every active role with its scope, in one statement (correlated counts, no loop). */
export async function closureAccountSql(tx: SqlExecutor, accountId: string): Promise<ClosureAccount | null> {
  const [row] = await tx.execute<{ id: string; full_name: string; email: string; roles: RoleRow[] }>(sql`
    select a.id, a.full_name, a.email::text as email, coalesce((
      select json_agg(json_build_object(
        'role', ra.role, 'network_id', n.id, 'network_name', n.name,
        'school_id', s.id, 'school_name', s.name, 'client_kind', s.kind, 'school_status', s.status,
        'plan_name', p.name, 'member_limit', s.member_limit,
        'active_members', (select count(*) from app.members m where m.school_id = s.id and m.status = 'active'),
        'school_contract', (select json_build_object('version', c.version, 'accepted_at', c.accepted_at)
                              from app.consents c
                              join app.role_assignments adm on adm.account_id = c.account_id and adm.school_id = s.id and adm.role = 'school_admin' and adm.status = 'active'
                             where c.doc_type = 'contrato_escola' order by c.accepted_at desc limit 1),
        'partner_id', pt.id, 'partner_name', pt.trade_name, 'partner_status', pt.status,
        'active_partnerships', (select count(*) from app.partnerships ps where ps.partner_id = pt.id and ps.status = 'active'),
        'partner_contract', (select json_build_object('version', c.version, 'accepted_at', c.accepted_at)
                               from app.consents c
                               join app.role_assignments own on own.account_id = c.account_id and own.partner_id = pt.id and own.role = 'partner_owner' and own.status = 'active'
                              where c.doc_type = 'termo_parceiro' order by c.accepted_at desc limit 1)
      ) order by ra.role, ra.created_at)
        from app.role_assignments ra
        left join app.networks n on n.id = ra.network_id
        left join app.schools s on s.id = ra.school_id
        left join app.plans p on p.id = s.plan_id
        left join app.partners pt on pt.id = ra.partner_id
       where ra.account_id = a.id and ra.status = 'active'), '[]'::json) as roles
      from app.accounts a where a.id = ${accountId}::uuid`);
  return row ? { id: row.id, fullName: row.full_name, email: row.email, roles: row.roles.map(roleOf) } : null;
}

/** The newest request of the account. The audit row is the record: `(entity, entity_id)` is indexed. */
export async function lastClosureRequestSql(tx: SqlExecutor, accountId: string): Promise<Date | null> {
  const [row] = await tx.execute<{ at: string | Date }>(sql`
    select created_at as at from app.audit_logs
     where entity = 'account' and entity_id = ${accountId}::uuid and action = ${ACTION}
     order by created_at desc limit 1`);
  return row ? new Date(row.at) : null;
}

/** D163 — when the account's open request was sent. */
export async function openClosureRequestSql(tx: SqlExecutor, accountId: string): Promise<Date | null> {
  const [row] = await tx.execute<{ at: string | Date }>(sql`
    select created_at as at from app.account_closure_requests where account_id = ${accountId}::uuid and closed_at is null`);
  return row ? new Date(row.at) : null;
}

/** D163 — the person cancels their own open request; the audit keeps who and when. */
export async function withdrawClosureSql(tx: SqlExecutor, accountId: string): Promise<boolean> {
  const rows = await tx.execute(sql`
    update app.account_closure_requests set status = 'cancelled', closed_by = ${accountId}::uuid, closed_at = now()
     where account_id = ${accountId}::uuid and closed_at is null returning id`);
  if (rows.length === 0) return false;
  await tx.execute(sql`select app.write_audit('account.closure_withdrawn', 'account', ${accountId}::uuid, null, null, null, null, null)`);
  return true;
}

/** Locks the account so two clicks cannot both pass the 24 h check; then request + audit + outbox in this transaction. */
export async function submitClosureSql(tx: SqlExecutor, accountId: string, compose: (account: ClosureAccount, now: Date) => ClosureSubmission): Promise<ClosureOutcome> {
  const [clock] = await tx.execute<{ now: string | Date }>(sql`select now() as now from app.accounts where id = ${accountId}::uuid for update`);
  if (!clock) return "no_role";
  const account = await closureAccountSql(tx, accountId);
  if (!account || account.roles.length === 0) return "no_role";
  if (await openClosureRequestSql(tx, accountId)) return "already_open";
  const now = new Date(clock.now);
  const next = nextClosureRequestAt(await lastClosureRequestSql(tx, accountId), now);
  if (next) return { tooSoon: next };

  const { contact, mail, auditAfter } = compose(account, now);
  await tx.execute(sql`insert into app.account_closure_requests (account_id, contact_name, contact_email, contact_phone, best_time, message)
    values (${accountId}::uuid, ${contact.name}, ${contact.email}, ${contact.phone}, ${contact.bestTime}, ${contact.message})`);
  await tx.execute(sql`select app.write_audit(${ACTION}, 'account', ${accountId}::uuid, null, null, null, ${JSON.stringify(auditAfter)}::text::jsonb, null)`);
  const payload = { kind: "account_closure_request", to: mail.to, replyTo: mail.replyTo, data: { subject: mail.subject, body: mail.body } };
  await tx.execute(sql`insert into app.outbox (topic, payload, dedupe_key)
    values ('email.notice', ${JSON.stringify(payload)}::text::jsonb, ${`account_closure:${accountId}:${now.toISOString().slice(0, 10)}`})`);
  return "sent";
}
