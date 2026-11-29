import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { ConfirmDeletionOutcome, DeletionBlocker } from "../application/account-deletion";

/** D148 statements. Only the privileged connection runs them (the table has no grants, the function no EXECUTE for sessions). */

export async function deletionBlockerSql(tx: SqlExecutor, accountId: string): Promise<DeletionBlocker | null> {
  const [row] = await tx.execute<{ has_role: boolean; minor: boolean }>(sql`
    select exists (select 1 from app.role_assignments where account_id = ${accountId}::uuid and status = 'active') as has_role,
           exists (select 1 from app.members where account_id = ${accountId}::uuid and birth_date > current_date - interval '18 years') as minor`);
  return row?.has_role ? "has_role" : row?.minor ? "minor" : null;
}

export async function saveDeletionCodeSql(tx: SqlExecutor, accountId: string, codeDigest: string): Promise<{ email: string; fullName: string }> {
  await tx.execute(sql`insert into app.account_deletion_codes (account_id, code_digest, expires_at)
    values (${accountId}::uuid, ${codeDigest}, now() + interval '15 minutes')
    on conflict (account_id) do update set code_digest = excluded.code_digest, expires_at = excluded.expires_at, attempts = 0, created_at = now()`);
  const [account] = await tx.execute<{ email: string; full_name: string }>(sql`select email::text as email, full_name from app.accounts where id = ${accountId}::uuid`);
  if (!account) throw new Error("account vanished while saving its deletion code");
  return { email: account.email, fullName: account.full_name };
}

/** The 5th wrong try deletes the code; a right one erases the account in this same transaction. */
export async function confirmDeletionSql(tx: SqlExecutor, accountId: string, codeDigest: string): Promise<ConfirmDeletionOutcome> {
  const [code] = await tx.execute<{ matches: boolean; live: boolean; attempts: number }>(sql`
    select code_digest = ${codeDigest} as matches, expires_at > now() as live, attempts
      from app.account_deletion_codes where account_id = ${accountId}::uuid for update`);
  if (!code || !code.live) return "expired";
  if (!code.matches) {
    if (code.attempts + 1 >= 5) await tx.execute(sql`delete from app.account_deletion_codes where account_id = ${accountId}::uuid`);
    else await tx.execute(sql`update app.account_deletion_codes set attempts = attempts + 1 where account_id = ${accountId}::uuid`);
    return code.attempts + 1 >= 5 ? "expired" : "wrong";
  }
  const [row] = await tx.execute<{ result: { erased: number; photo_paths: string[]; account_ids: string[] } }>(sql`
    select app_private.erase_own_account(${accountId}::uuid) as result`);
  if (!row) throw new Error("erase_own_account returned no row");
  return { erased: row.result.erased, photoPaths: row.result.photo_paths, accountIds: row.result.account_ids };
}
