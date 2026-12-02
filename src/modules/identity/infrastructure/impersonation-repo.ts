import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { SessionContext } from "../application/ports";
import { loadSessionContext } from "./session-context-repo";

/**
 * D157 windows. Every call runs AS THE ADMIN (the SQL functions read auth.uid()) and is `writable`: it is the one
 * thing allowed to write inside a support-mode request (audit row, window state). The functions themselves refuse
 * anyone who is not a super admin and any row that is not the caller's.
 */
const windowSchema = z.object({ target_account_id: z.uuid(), profile_key: z.string(), expires_at: z.coerce.date(), reason: z.string() });

export interface ImpersonationWindow {
  targetAccountId: string;
  profileKey: string;
  expiresAt: Date;
  reason: string;
}

export interface ImpersonationAdmin {
  accountId: string;
  sessionId: string;
  requestIp?: string | undefined;
}

export async function startImpersonation(admin: ImpersonationAdmin, targetAccountId: string, profileKey: string, reason: string): Promise<string> {
  const rows = await withUserTransaction(
    { accountId: admin.accountId, requestIp: admin.requestIp },
    (tx) => tx.execute<{ id: string }>(sql`select app.impersonation_start(${targetAccountId}::uuid, ${profileKey}, ${admin.sessionId}::uuid, ${reason}) as id`),
    { writable: true },
  );
  return z.uuid().parse(rows[0]?.id);
}

/** The live window, or null (not yours, other session, ended, expired, target no longer active). Audits the page. */
export async function checkImpersonation(admin: ImpersonationAdmin, id: string, path: string): Promise<ImpersonationWindow | null> {
  const rows = await withUserTransaction(
    { accountId: admin.accountId, requestIp: admin.requestIp },
    (tx) => tx.execute(sql`select * from app.impersonation_check(${id}::uuid, ${admin.sessionId}::uuid, ${path.slice(0, 200)})`),
    { writable: true },
  );
  const row = rows[0];
  if (!row) return null;
  const parsed = windowSchema.parse(row);
  return { targetAccountId: parsed.target_account_id, profileKey: parsed.profile_key, expiresAt: parsed.expires_at, reason: parsed.reason };
}

/** Ends the caller's window; returns who was being viewed (null when nothing was open: ending is idempotent). */
export async function endImpersonation(admin: ImpersonationAdmin, id: string): Promise<string | null> {
  const rows = await withUserTransaction(
    { accountId: admin.accountId, requestIp: admin.requestIp },
    (tx) => tx.execute<{ target: string | null }>(sql`select app.impersonation_end(${id}::uuid, 'ended') as target`),
    { writable: true },
  );
  return z.uuid().nullable().parse(rows[0]?.target ?? null);
}

/** The target's own context (profiles as they stand now). No session exists for the target: `sessionLive` is meaningless here. */
export function loadTargetContext(accountId: string): Promise<SessionContext | null> {
  return loadSessionContext({ accountId, sessionId: crypto.randomUUID(), aal: "aal1", amr: undefined });
}
