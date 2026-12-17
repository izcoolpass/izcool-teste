import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import { testUserIds } from "../support/auth-users";

/**
 * The REAL app wrappers (not the harness): their setup statement is pipelined with the work's first
 * query instead of awaited, so these tests pin that every statement — the very first one, and ones
 * sent in parallel — already runs with the role and claims applied. A regression here would mean
 * queries running as the pooler's owner role, i.e. without RLS.
 */
type Seen = { role: string; uid: string | null; sub: string; claims_role: string | null; ip: string };

const seenSql = sql`select current_user::text as role, auth.uid()::text as uid,
  current_setting('request.jwt.claim.sub', true) as sub,
  nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role' as claims_role,
  current_setting('app.request_ip', true) as ip`;

let accountId: string;
let ownerRole: string;

beforeAll(async () => {
  [accountId] = (await testUserIds()) as [string];
  ownerRole = await withSystemTransaction({ actorAccountId: null, purpose: "db-session test" }, async (tx) => {
    const [row] = await tx.execute<{ role: string }>(sql`select current_user::text as role`);
    return row!.role;
  });
});

afterAll(async () => {
  await closeDatabase();
});

describe("withUserTransaction", () => {
  it("applies the role and claims to the very first statement, every time", async () => {
    for (let i = 0; i < 25; i++) {
      const [seen] = await withUserTransaction({ accountId, requestIp: "203.0.113.7" }, async (tx) => await tx.execute<Seen>(seenSql));
      expect(seen).toEqual({ role: "authenticated", uid: accountId, sub: accountId, claims_role: "authenticated", ip: "203.0.113.7" });
    }
  });

  it("applies them to statements sent in parallel", async () => {
    const rows = await withUserTransaction({ accountId }, async (tx) => await Promise.all([tx.execute<Seen>(seenSql), tx.execute<Seen>(seenSql), tx.execute<Seen>(seenSql)]));
    for (const [seen] of rows) expect(seen?.role).toBe("authenticated");
  });

  it("keeps RLS on: an account with no profile sees no members", async () => {
    const [row] = await withUserTransaction({ accountId }, async (tx) => await tx.execute<{ n: number }>(sql`select count(*)::int as n from app.members`));
    expect(row?.n).toBe(0);
  });

  it("rolls back and surfaces the work's error", async () => {
    await expect(withUserTransaction({ accountId }, async (tx) => await tx.execute(sql`select 1 / 0`))).rejects.toThrow();
    const [seen] = await withUserTransaction({ accountId }, async (tx) => await tx.execute<Seen>(seenSql));
    expect(seen?.role).toBe("authenticated");
  });

  it("D157: readOnly turns the transaction read only, writable overrides it, and the first write is refused", async () => {
    const probe = sql`select current_setting('transaction_read_only') as ro`;
    const [ro] = await withUserTransaction({ accountId }, async (tx) => await tx.execute<{ ro: string }>(probe), { readOnly: true });
    expect(ro?.ro).toBe("on");
    const [rw] = await withUserTransaction({ accountId }, async (tx) => await tx.execute<{ ro: string }>(probe), { readOnly: true, writable: true });
    expect(rw?.ro).toBe("off");
    await expect(
      withUserTransaction({ accountId }, async (tx) => await tx.execute(sql`update app.accounts set full_name = full_name where false`), { readOnly: true }),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/read-only/i) } });
  });

  it("refuses a malformed account id before touching the database", async () => {
    await expect(withUserTransaction({ accountId: "not-a-uuid" }, async () => 1)).rejects.toThrow("invalid account id");
  });
});

describe("withSystemTransaction", () => {
  it("runs as the owner with the actor recorded, from the first statement", async () => {
    for (let i = 0; i < 10; i++) {
      const [seen] = await withSystemTransaction({ actorAccountId: accountId, requestIp: "198.51.100.2", purpose: "db-session test" }, async (tx) =>
        await tx.execute<Seen & { app: string }>(sql`select current_user::text as role, current_setting('request.jwt.claim.sub', true) as sub,
          current_setting('app.request_ip', true) as ip, current_setting('application_name') as app`),
      );
      expect(seen).toMatchObject({ role: ownerRole, sub: accountId, ip: "198.51.100.2", app: "izcool-pass-system:db-session test" });
    }
    expect(ownerRole).not.toBe("authenticated");
  });
});
