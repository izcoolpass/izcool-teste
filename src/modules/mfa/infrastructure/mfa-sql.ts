import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";

/**
 * Transaction-scoped SQL of the recovery codes. None of these opens a transaction: the caller's one
 * transaction (and the audit row it writes) wraps them. Only the privileged connection can reach the table.
 */

export type MfaNoticeKind = "enabled" | "recovered" | "reset";

export async function unusedCodeCountSql(tx: SqlExecutor, accountId: string): Promise<number> {
  const [row] = await tx.execute<{ count: number }>(
    sql`select count(*)::int as count from app.mfa_recovery_codes where account_id = ${accountId}::uuid and used_at is null`,
  );
  return row?.count ?? 0;
}

/** Unused codes and when the current batch was generated (every regeneration replaces the batch). */
export async function codeSummarySql(tx: SqlExecutor, accountId: string): Promise<{ unused: number; generatedAt: string | null }> {
  const [row] = await tx.execute<{ unused: number; generated_at: string | null }>(sql`
    select count(*) filter (where used_at is null)::int as unused, max(created_at)::text as generated_at
      from app.mfa_recovery_codes where account_id = ${accountId}::uuid`);
  return { unused: row?.unused ?? 0, generatedAt: row?.generated_at ?? null };
}

/** The person is told at the account's own address (outbox topic `email.notice`), in the caller's transaction. */
export async function queueMfaNoticeSql(tx: SqlExecutor, accountId: string, what: MfaNoticeKind): Promise<void> {
  await tx.execute(sql`insert into app.outbox (topic, payload)
    select 'email.notice', jsonb_build_object('kind', 'mfa_changed', 'to', a.email::text, 'data', jsonb_build_object('what', ${what}::text))
      from app.accounts a where a.id = ${accountId}::uuid`);
}

/** Ends the account's sessions except `keepSessionId` (refresh tokens cascade); returns how many ended. */
export async function endOtherSessionsSql(tx: SqlExecutor, accountId: string, keepSessionId: string | null): Promise<number> {
  const rows = await tx.execute<{ n: number }>(sql`
    with gone as (delete from auth.sessions where user_id = ${accountId}::uuid and (${keepSessionId}::uuid is null or id <> ${keepSessionId}::uuid) returning 1)
    select count(*)::int as n from gone`);
  return rows[0]?.n ?? 0;
}

/** Drops the account's codes and stores `digests` in their place, then audits `action` (turns `mfa_required` on; on enabling, tells the person). */
export async function replaceCodesSql(
  tx: SqlExecutor,
  accountId: string,
  digests: readonly string[],
  action: "account.mfa_enabled" | "account.mfa_codes_regenerated",
): Promise<void> {
  await tx.execute(sql`delete from app.mfa_recovery_codes where account_id = ${accountId}::uuid`);
  const rows = sql.join(digests.map((digest) => sql`(${accountId}::uuid, ${digest})`), sql`, `);
  await tx.execute(sql`insert into app.mfa_recovery_codes (account_id, code_digest) values ${rows}`);
  // D154: from now on every sign-in asks for the app code (the guard reads this flag). Set on new codes too, so an
  // enabling whose database step failed after Auth verified the factor is repaired by "Gerar novos códigos".
  await tx.execute(sql`update app.accounts set mfa_required = true where id = ${accountId}::uuid`);
  if (action === "account.mfa_enabled") await queueMfaNoticeSql(tx, accountId, "enabled");
  await tx.execute(sql`select app.write_audit(${action}, 'account', ${accountId}::uuid, null, null, null,
    ${JSON.stringify({ recoveryCodes: digests.length })}::text::jsonb, null)`);
}

/** One statement flips `used_at` (two requests with the same code cannot both win); the use is audited in the same transaction. */
export async function consumeCodeSql(tx: SqlExecutor, accountId: string, digest: string): Promise<boolean> {
  const rows = await tx.execute<{ id: string }>(sql`update app.mfa_recovery_codes set used_at = now()
    where account_id = ${accountId}::uuid and code_digest = ${digest} and used_at is null returning id`);
  if (rows.length !== 1) return false;
  await tx.execute(sql`select app.write_audit('account.mfa_recovery_code_used', 'account', ${accountId}::uuid, null, null, null,
    ${JSON.stringify({ codeId: rows[0]!.id })}::text::jsonb, null)`);
  return true;
}

/** Marks every remaining code as used, ends the other sessions, queues the notice and audits `account.mfa_recovered`. */
export async function revokeCodesSql(tx: SqlExecutor, accountId: string, keepSessionId: string | null): Promise<void> {
  const revoked = await tx.execute(sql`update app.mfa_recovery_codes set used_at = now()
    where account_id = ${accountId}::uuid and used_at is null returning id`);
  const sessions = await endOtherSessionsSql(tx, accountId, keepSessionId);
  await queueMfaNoticeSql(tx, accountId, "recovered");
  await tx.execute(sql`select app.write_audit('account.mfa_recovered', 'account', ${accountId}::uuid, null, null, null,
    ${JSON.stringify({ revokedCodes: revoked.length, endedSessions: sessions })}::text::jsonb, null)`);
}
