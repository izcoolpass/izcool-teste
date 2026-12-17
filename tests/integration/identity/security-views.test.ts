import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { alertFor } from "@/modules/security/application/alerts";
import { parseAuditFilters, parseSecurityFilters } from "@/modules/security/domain/filters";
import { filterOptionsSql, listAuditLogsSql, listSecurityEventsSql, securityEventSql, securitySummarySql } from "@/modules/security/infrastructure/events-sql";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { sql, withRollback, type Tx } from "../support/db";
import { createAccount, createSchool, hex64 } from "../support/fixtures";

/** D118 — the readers behind /admin/seguranca and /admin/seguranca/auditoria, and the alert outbox row. Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await closeDatabase();
  await sql.end({ timeout: 2 });
});

const dialect = new PgDialect();
const executorFor = (tx: Tx): SqlExecutor => ({
  async execute<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
    const compiled = dialect.sqlToQuery(query);
    return (await tx.unsafe(compiled.sql, compiled.params as never[])) as unknown as T[];
  },
});

interface Seed {
  kind?: string;
  severity?: "info" | "warning" | "critical";
  digest?: string | null;
  actor?: string | null;
  school?: string | null;
  lastSeen?: string;
  occurrences?: number;
}

async function seedEvent(tx: Tx, s: Seed = {}): Promise<string> {
  const lastSeen = s.lastSeen ?? new Date().toISOString();
  const [row] = await tx<{ id: string }[]>`
    insert into app.security_events (kind, severity, fingerprint, actor_account_id, school_id, digest, occurrences, first_seen_at, last_seen_at, method, path, status_code)
    values (${s.kind ?? "app.error"}, ${s.severity ?? "warning"}::app.security_severity, ${hex64()}, ${s.actor ?? null}, ${s.school ?? null},
            ${s.digest ?? null}, ${s.occurrences ?? 1}, ${lastSeen}::timestamptz, ${lastSeen}::timestamptz, 'GET', '/x', 500)
    returning id`;
  return row!.id;
}

describe("security events reader", () => {
  it("filters by severity, kind (exact and prefix), digest, account e-mail, school and period", async () => {
    await withRollback(async (tx) => {
      const ex = executorFor(tx);
      const account = await createAccount(tx, users[0]!);
      const school = await createSchool(tx);
      const email = (await tx<{ email: string }[]>`select email::text from app.accounts where id = ${account}`)[0]!.email;
      // Its own digest scopes the period checks: the shared TEST database has far more than 50 recent events.
      const oldCode = `digest-old-${hex64().slice(0, 12)}`;
      const old = await seedEvent(tx, { kind: "auth.login_failed", severity: "info", digest: oldCode, lastSeen: new Date(Date.now() - 10 * 86_400_000).toISOString() });
      const err = await seedEvent(tx, { kind: "app.error", digest: "digest-1", actor: account, school: school });
      const crit = await seedEvent(tx, { kind: "counter.pin_lockout", severity: "critical" });

      const ids = async (params: Record<string, string>) => (await listSecurityEventsSql(ex, parseSecurityFilters(params), 50)).map((r) => r.id);
      expect(await ids({ severity: "critical" })).toContain(crit);
      expect(await ids({ severity: "critical" })).not.toContain(err);
      expect(await ids({ kind: "app.error" })).toContain(err);
      expect(await ids({ kind: "counter" })).toEqual(expect.arrayContaining([crit]));
      expect(await ids({ kind: "counter" })).not.toContain(err);
      expect(await ids({ kind: "app" })).toContain(err);
      expect(await ids({ code: "digest-1" })).toEqual([err]);
      expect(await ids({ account: email })).toEqual([err]);
      expect(await ids({ account: "nobody@acc.test" })).toEqual([]);
      expect(await ids({ school: school })).toEqual([err]);
      expect(await ids({ period: "24h", code: oldCode })).not.toContain(old);
      expect(await ids({ period: "30d", code: oldCode })).toContain(old);
      expect(await ids({ period: "all", code: oldCode })).toContain(old);
    });
  });

  it("custom dates are whole days in America/Sao_Paulo (inclusive)", async () => {
    await withRollback(async (tx) => {
      const ex = executorFor(tx);
      // 2020-03-10 02:30Z is still 2020-03-09 in Sao Paulo (UTC-3).
      const lateNight = await seedEvent(tx, { lastSeen: "2020-03-10T02:30:00Z" });
      const nextDay = await seedEvent(tx, { lastSeen: "2020-03-10T12:00:00Z" });
      const day9 = (await listSecurityEventsSql(ex, parseSecurityFilters({ from: "2020-03-09", to: "2020-03-09" }), 50)).map((r) => r.id);
      expect(day9).toContain(lateNight);
      expect(day9).not.toContain(nextDay);
      const day10 = (await listSecurityEventsSql(ex, parseSecurityFilters({ from: "2020-03-10", to: "2020-03-10" }), 50)).map((r) => r.id);
      expect(day10).toEqual([nextDay]);
    });
  });

  it("keyset pagination: newest first, no gaps or repeats, ties on the same instant broken by id", async () => {
    await withRollback(async (tx) => {
      const ex = executorFor(tx);
      const at = "2020-05-01T12:00:00.123456Z"; // microseconds that JS would truncate
      const ids = [];
      const digest = `kp${Date.now().toString(36)}`; // isolates this test from real events in the test DB
      for (let i = 0; i < 5; i += 1) ids.push(await seedEvent(tx, { kind: "auth.link_invalid", lastSeen: at, digest }));
      const filters = { kind: "auth.link_invalid", period: "all", code: digest };
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 4; page += 1) {
        const rows = await listSecurityEventsSql(ex, parseSecurityFilters({ ...filters, ...(cursor ? { cursor } : {}) }), 2);
        seen.push(...rows.map((r) => r.id));
        cursor = rows.length === 2 ? rows[1]!.id : null;
        if (!cursor) break;
      }
      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5);
      expect([...seen].sort()).toEqual([...ids].sort());
      expect(seen).toEqual([...seen].sort().reverse());
    });
  });

  it("a cursor whose row no longer exists falls back to the first page instead of an empty one", async () => {
    await withRollback(async (tx) => {
      const ex = executorFor(tx);
      const digest = `cg${Date.now().toString(36)}`;
      for (let i = 0; i < 3; i += 1) await seedEvent(tx, { kind: "auth.link_invalid", lastSeen: "2020-06-01T12:00:00Z", digest });
      const filters = { kind: "auth.link_invalid", period: "all", code: digest };
      const first = await listSecurityEventsSql(ex, parseSecurityFilters(filters), 50);
      const gone = await listSecurityEventsSql(ex, parseSecurityFilters({ ...filters, cursor: "00000000-0000-4000-8000-000000000000" }), 50);
      expect(first).toHaveLength(3);
      expect(gone.map((r) => r.id)).toEqual(first.map((r) => r.id));
    });
  });

  it("detail returns every field including ip, user agent, metadata", async () => {
    await withRollback(async (tx) => {
      const [row] = await tx<{ id: string }[]>`
        insert into app.security_events (kind, severity, fingerprint, ip, user_agent, message, metadata, digest)
        values ('app.error', 'warning', ${hex64()}, '203.0.113.9', 'UA test', 'Erro', '{"renderSource":"server"}'::jsonb, 'dg') returning id`;
      const detail = await securityEventSql(executorFor(tx), row!.id);
      expect(detail).toMatchObject({ ip: "203.0.113.9", userAgent: "UA test", message: "Erro", metadata: { renderSource: "server" }, digest: "dg", method: null });
      expect(await securityEventSql(executorFor(tx), "00000000-0000-4000-8000-000000000000")).toBeNull();
    });
  });

  it("summary counts app.error occurrences in 24 h and critical in 7 days; options list schools and stores", async () => {
    await withRollback(async (tx) => {
      const ex = executorFor(tx);
      const before = await securitySummarySql(ex);
      await seedEvent(tx, { kind: "app.error", occurrences: 3 });
      await seedEvent(tx, { kind: "app.error", occurrences: 5, lastSeen: new Date(Date.now() - 2 * 86_400_000).toISOString() });
      await seedEvent(tx, { kind: "x.crit", severity: "critical", occurrences: 2, lastSeen: new Date(Date.now() - 2 * 86_400_000).toISOString() });
      const after = await securitySummarySql(ex);
      expect(after.errors24h - before.errors24h).toBe(3);
      expect(after.critical7d - before.critical7d).toBe(2);
      const school = await createSchool(tx);
      expect((await filterOptionsSql(ex)).schools.map((s) => s.id)).toContain(school);
    });
  });
});

describe("audit reader", () => {
  it("filters by action prefix, entity and actor; keyset by seq has no gaps or repeats", async () => {
    await withRollback(async (tx) => {
      const ex = executorFor(tx);
      const account = await createAccount(tx, users[0]!);
      await tx`select set_config('request.jwt.claim.sub', ${account}, true)`;
      const entity = "11111111-1111-4111-8111-111111111111";
      for (let i = 0; i < 5; i += 1) {
        await tx`select app.write_audit('account.email_change', 'account', ${entity}::uuid, null, null, '{"email":"a***@x.co"}'::jsonb, '{"email":"b***@x.co"}'::jsonb, 'teste')`;
      }
      await tx`select app.write_audit('account.profile', 'account', ${entity}::uuid, null, null, null, null, null)`;
      const email = (await tx<{ email: string }[]>`select email::text from app.accounts where id = ${account}`)[0]!.email;

      const base = { action: "account.email_change", entityId: entity, account: email, period: "24h" };
      expect((await listAuditLogsSql(ex, parseAuditFilters({ ...base, action: "account" }), 50)).length).toBe(6);
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 4; page += 1) {
        const rows = await listAuditLogsSql(ex, parseAuditFilters({ ...base, ...(cursor ? { cursor } : {}) }), 2);
        seen.push(...rows.map((r) => r.seq));
        expect(rows.every((r) => r.action === "account.email_change" && r.actor?.id === account && r.justification === "teste")).toBe(true);
        cursor = rows.length === 2 ? rows[1]!.seq : null;
        if (!cursor) break;
      }
      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5);
      expect(seen.map(Number)).toEqual([...seen.map(Number)].sort((a, b) => b - a));
      expect(await listAuditLogsSql(ex, parseAuditFilters({ entity: "school", entityId: entity }), 50)).toEqual([]);
    });
  });
});

describe("alert outbox row", () => {
  it("at most one row per kind per hour (dedupe_key), a new kind gets its own", async () => {
    await withRollback(async (tx) => {
      const now = new Date("2031-01-01T10:20:00Z");
      const enqueue = async (kind: string) => {
        const notice = alertFor({ kind, severity: "critical", path: "/p", message: "m" }, 1, ["ops@example.com"], now)!;
        await tx`insert into app.outbox (topic, payload, dedupe_key) values ('email.notice', ${JSON.stringify(notice.payload)}::text::jsonb, ${notice.dedupeKey})
                 on conflict (dedupe_key) do nothing`;
        return notice.dedupeKey;
      };
      const key = await enqueue("zz.alert_test");
      await enqueue("zz.alert_test");
      await enqueue("zz.alert_other");
      const n = (await tx<{ n: string }[]>`select count(*)::text as n from app.outbox where dedupe_key = ${key}`)[0]!.n;
      expect(n).toBe("1");
      const total = (await tx<{ total: string }[]>`select count(*)::text as total from app.outbox where dedupe_key like 'alert:zz.alert_%:2031010110'`)[0]!.total;
      expect(total).toBe("2");
      const [row] = await tx<{ topic: string; payload: { kind: string; to: string } }[]>`select topic, payload from app.outbox where dedupe_key = ${key}`;
      expect(row).toMatchObject({ topic: "email.notice", payload: { kind: "alert", to: ["ops@example.com"] } });
    });
  });
});
