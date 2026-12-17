import "server-only";
import { sql } from "drizzle-orm";
import { headers } from "next/headers";
import { IMPERSONATING_HEADER } from "../http/impersonation-cookie";
import { database, type Transaction } from "./connection";
import { countTransaction } from "./trips";

/** What the DB needs to know about the caller. `accountId` comes from a server-verified JWT. */
export interface SessionIdentity {
  accountId: string;
  /** Trusted client IP (platform header only, V19); recorded by write_audit. */
  requestIp?: string | undefined;
}

export interface SessionOptions {
  /** Only the impersonation repository: its check/end write (audit, window state) even inside a support-mode request. */
  writable?: boolean;
  /** Forces read-only regardless of the request (tests, and callers that know better than the header). */
  readOnly?: boolean;
}

/** Outside a request scope (tests, cron after the response) `headers()` throws: that is "not impersonating". */
async function requestIsImpersonating(): Promise<boolean> {
  try {
    return (await headers()).get(IMPERSONATING_HEADER) === "1";
  } catch {
    return false;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs `work` in ONE transaction as the Postgres role `authenticated` with the caller's claims, so
 * RLS policies and column grants apply to every statement (defense in depth under the app checks).
 * Claims are bound parameters — never string-interpolated (hardening over the Drizzle docs sample).
 *
 * One setup statement switches the role (`set_config('role', …)`, as Supabase's Data API does) and
 * is sent BEFORE `work` starts, without waiting for its answer: postgres.js keeps the order of the
 * statements on the transaction's connection, so `work`'s first query travels pipelined right
 * behind it and already runs as `authenticated` (tests/integration/infra/db-session.test.ts pins this).
 * If the setup fails, the transaction is aborted and its error is the one thrown.
 *
 * D157: in a support-mode request the setup also turns `transaction_read_only` on, so the database itself
 * refuses any write made in the target's name (the header is read BEFORE the transaction opens).
 */
export async function withUserTransaction<T>(identity: SessionIdentity, work: (tx: Transaction) => Promise<T>, options: SessionOptions = {}): Promise<T> {
  if (!UUID.test(identity.accountId)) throw new Error("invalid account id");
  const readOnly = options.writable ? false : (options.readOnly ?? (await requestIsImpersonating()));
  const claims = JSON.stringify({ sub: identity.accountId, role: "authenticated" });
  countTransaction();
  return database().transaction(async (tx) => {
    const setup = tx
      .execute(sql`select
        set_config('role', 'authenticated', true),
        set_config('request.jwt.claims', ${claims}, true),
        set_config('request.jwt.claim.sub', ${identity.accountId}, true),
        set_config('app.request_ip', ${identity.requestIp ?? ""}, true)${readOnly ? sql`, set_config('transaction_read_only', 'on', true)` : sql``}`)
      .then(() => undefined);
    const [, result] = await Promise.all([setup, work(tx)]);
    return result;
  });
}
