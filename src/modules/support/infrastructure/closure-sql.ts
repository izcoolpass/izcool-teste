import { sql, type SQL } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { ClosurePage, ClosureRecord, ClosureRow, ClosureTarget, ConcludeOutcome } from "../application/closure-ports";
import { ACCOUNTS_PAGE_SIZE, pageWindow } from "../domain/account-list";
import type { SoleAdminScope } from "../domain/closure";

/** D163 statements. Only the privileged connection runs them (the table has no grant); never selects a CPF. */

const iso = (column: SQL) => sql`(to_json(${column}) #>> '{}')`;
const ROW = sql`r.id, r.account_id as "accountId", a.full_name as "fullName", a.email::text as email, r.status,
  ${iso(sql`r.created_at`)} as "createdAt", ${iso(sql`r.closed_at`)} as "closedAt"`;

export async function openClosureCountSql(tx: SqlExecutor): Promise<number> {
  const [row] = await tx.execute<{ n: number }>(sql`select count(*)::int as n from app.account_closure_requests where closed_at is null`);
  return row?.n ?? 0;
}

export async function listClosuresSql(tx: SqlExecutor, requested: number): Promise<ClosurePage> {
  const [count] = await tx.execute<{ n: number }>(sql`select count(*)::int as n from app.account_closure_requests`);
  const total = count?.n ?? 0;
  const { page, pageCount, offset } = pageWindow(total, requested);
  const rows = await tx.execute<ClosureRow & Record<string, unknown>>(sql`
    select ${ROW} from app.account_closure_requests r join app.accounts a on a.id = r.account_id
     order by r.closed_at desc nulls first, r.created_at, r.id limit ${ACCOUNTS_PAGE_SIZE} offset ${offset}`);
  return { rows, total, page, pageCount };
}

export async function findClosureSql(tx: SqlExecutor, requestId: string): Promise<ClosureRecord | null> {
  const [row] = await tx.execute<ClosureRecord & Record<string, unknown>>(sql`
    select ${ROW}, r.contact_name as "contactName", r.contact_email as "contactEmail", r.contact_phone as "contactPhone",
           r.best_time as "bestTime", r.message, r.internal_note as "internalNote", r.close_reason as "closeReason",
           (r.status = 'cancelled' and r.closed_by is not distinct from r.account_id) as withdrawn, c.full_name as "closedByName"
      from app.account_closure_requests r
      join app.accounts a on a.id = r.account_id
      left join app.accounts c on c.id = r.closed_by
     where r.id = ${requestId}::uuid`);
  return row ?? null;
}

/**
 * The scopes where the account is the only ACTIVE person in charge. A cancelled institution or network
 * and a blocked store have no contract running, so they do not count; secretaria never does.
 */
export async function soleAdminOfSql(tx: SqlExecutor, accountId: string): Promise<SoleAdminScope[]> {
  return tx.execute<SoleAdminScope & Record<string, unknown>>(sql`
    select ra.role, coalesce(s.name, p.trade_name, n.name) as name
      from app.role_assignments ra
      left join app.schools s on s.id = ra.school_id
      left join app.partners p on p.id = ra.partner_id
      left join app.networks n on n.id = ra.network_id
     where ra.account_id = ${accountId}::uuid and ra.status = 'active' and ra.role <> 'school_staff'
       and coalesce(s.status::text, p.status::text, n.status::text, 'active') not in ('cancelled', 'blocked')
       and not exists (
         select 1 from app.role_assignments o join app.accounts oa on oa.id = o.account_id and oa.status = 'active'
          where o.role = ra.role and o.status = 'active' and o.account_id <> ra.account_id
            and o.school_id is not distinct from ra.school_id and o.partner_id is not distinct from ra.partner_id
            and o.network_id is not distinct from ra.network_id)
     order by ra.role, name`);
}

export async function progressClosureSql(tx: SqlExecutor, target: ClosureTarget, change: { status: "new" | "in_contact"; note: string }): Promise<boolean> {
  const rows = await tx.execute(sql`
    update app.account_closure_requests set status = ${change.status}, internal_note = ${change.note || null}
     where id = ${target.requestId}::uuid and account_id = ${target.accountId}::uuid and closed_at is null returning id`);
  if (rows.length === 0) return false;
  await audit(tx, "support.closure_update", target, null, { status: change.status, note: change.note !== "" }, null);
  return true;
}

export async function cancelClosureSql(tx: SqlExecutor, target: ClosureTarget, reason: string, actorId: string): Promise<boolean> {
  if (!(await close(tx, target, "cancelled", reason, actorId))) return false;
  await notify(tx, target, "account_closure_cancelled", { reason });
  await audit(tx, "support.closure_cancel", target, null, null, reason);
  return true;
}

export async function concludeClosureSql(tx: SqlExecutor, target: ClosureTarget, reason: string, actorId: string): Promise<ConcludeOutcome> {
  const locked = await tx.execute(sql`
    select 1 from app.account_closure_requests where id = ${target.requestId}::uuid and account_id = ${target.accountId}::uuid and closed_at is null for update`);
  if (locked.length === 0) return { kind: "not_open" };

  // The account lock stops a role granted meanwhile from being revoked unchecked. Accounts before the advisory lock: same order as support_set_status.
  await tx.execute(sql`select 1 from app.accounts where id = ${target.accountId}::uuid for update`);
  await tx.execute(sql`select 1 from app.accounts where id = ${actorId}::uuid for key share`);
  // Serialized per scope, like the network's last-admin rule: two people in charge of one scope cannot both leave at once.
  const mine = (column: SQL) => sql`(select ${column} from app.role_assignments where account_id = ${target.accountId}::uuid and status = 'active')`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('app.super_admin_set'))`);
  await tx.execute(sql`select 1 from app.networks where id in ${mine(sql`network_id`)} order by id for update`);
  await tx.execute(sql`select 1 from app.schools where id in ${mine(sql`school_id`)} order by id for update`);
  await tx.execute(sql`select 1 from app.partners where id in ${mine(sql`partner_id`)} order by id for update`);
  const scopes = await soleAdminOfSql(tx, target.accountId);
  if (scopes.length > 0) return { kind: "sole_admin", scopes };

  const removed = await tx.execute<{ role: string; network_id: string | null; school_id: string | null; partner_id: string | null }>(sql`
    update app.role_assignments set status = 'revoked' where account_id = ${target.accountId}::uuid and status = 'active'
    returning role, network_id, school_id, partner_id`);
  // D175: an invitation still waiting for an answer is taken back with the roles.
  await tx.execute(sql`update app.role_invitations set status = 'revoked', decided_at = now() where account_id = ${target.accountId}::uuid and status = 'pending'`);
  // An invite still waiting for someone who now holds no role must not go out (same rule as a network admin removal).
  await tx.execute(sql`update app.outbox set status = 'failed', processed_at = now(), last_error = 'Cancelado: o acesso foi removido.'
    where topic = 'auth.invite' and status = 'pending' and payload->>'account_id' = ${target.accountId}
      and not exists (select 1 from app.members where account_id = ${target.accountId}::uuid)`);
  await tx.execute(sql`delete from auth.sessions where user_id = ${target.accountId}::uuid`);
  await close(tx, target, "concluded", reason, actorId);
  await notify(tx, target, "account_closure_concluded", {});
  await audit(tx, "support.closure_conclude", target, { roles: removed }, null, reason);
  return { kind: "ok", rolesRemoved: removed.length };
}

async function close(tx: SqlExecutor, target: ClosureTarget, status: "concluded" | "cancelled", reason: string, actorId: string): Promise<boolean> {
  const rows = await tx.execute(sql`
    update app.account_closure_requests set status = ${status}, close_reason = ${reason}, closed_by = ${actorId}::uuid, closed_at = now()
     where id = ${target.requestId}::uuid and account_id = ${target.accountId}::uuid and closed_at is null returning id`);
  return rows.length > 0;
}

/** One e-mail to the login address and one to the contact address (once, when they are the same): the contact was typed by hand, so neither sees the other. */
const notify = (tx: SqlExecutor, target: ClosureTarget, kind: string, data: Record<string, string>) =>
  tx.execute(sql`insert into app.outbox (topic, payload)
    select 'email.notice', jsonb_build_object('kind', ${kind}::text, 'data', ${JSON.stringify(data)}::text::jsonb, 'to', t.address)
      from (select lower(a.email::text) as address from app.accounts a where a.id = ${target.accountId}::uuid
            union select lower(r.contact_email) from app.account_closure_requests r where r.id = ${target.requestId}::uuid) t`);

const audit = (tx: SqlExecutor, action: string, target: ClosureTarget, before: object | null, after: object | null, reason: string | null) =>
  tx.execute(sql`select app.write_audit(${action}, 'account', ${target.accountId}::uuid, null::uuid, null::uuid,
    ${before ? JSON.stringify(before) : null}::text::jsonb, ${after ? JSON.stringify(after) : null}::text::jsonb, ${reason})`);
