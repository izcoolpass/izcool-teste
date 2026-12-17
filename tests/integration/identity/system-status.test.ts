import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseSecurityFilters } from "@/modules/security/domain/filters";
import { listSecurityEventsSql } from "@/modules/security/infrastructure/events-sql";
import { jobRowsSql, recordJobRunSql, systemStatusSql } from "@/modules/security/infrastructure/system-sql";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { hex64 } from "../support/fixtures";

/** D173 — daily jobs and the Sistema page. Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await sql.end({ timeout: 2 });
});

const dialect = new PgDialect();
const executorFor = (tx: Tx): SqlExecutor => ({
  async execute<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
    const compiled = dialect.sqlToQuery(query);
    return (await tx.unsafe(compiled.sql, compiled.params as never[])) as unknown as T[];
  },
});

describe("job_status", () => {
  it("a failure keeps the last good run, and the next good run clears the error", async () => {
    await withRollback(async (tx) => {
      const db = executorFor(tx);
      const push = async () => (await jobRowsSql(db)).find((r) => r.job === "push")!;
      await recordJobRunSql(db, "push", null);
      const good = await push();
      expect(good.lastOkAt).not.toBeNull();
      await recordJobRunSql(db, "push", "sem conexão");
      expect(await push()).toMatchObject({ lastOkAt: good.lastOkAt, lastError: "sem conexão" });
      await recordJobRunSql(db, "push", null);
      expect((await push()).lastError).toBeNull();
    });
  });

  it("no session reads it", async () => {
    await withRollback(async (tx) => {
      await expectPgError(asUser(tx, users[0]!, (sp) => sp`select * from app.job_status`), PERMISSION_DENIED);
    });
  });
});

describe("systemStatusSql", () => {
  it("counts waiting and undelivered e-mails, and errors of the week", async () => {
    await withRollback(async (tx) => {
      const db = executorFor(tx);
      const before = await systemStatusSql(db);
      await tx`insert into app.outbox (topic, payload, status, processed_at, created_at) values
        ('email.notice', '{}', 'pending', null, '2020-01-01'), ('email.notice', '{}', 'dead', now(), now()), ('email.notice', '{}', 'failed', now() - interval '40 days', now())`;
      await tx`insert into app.security_events (kind, severity, fingerprint, occurrences, last_seen_at) values
        ('app.error', 'warning', ${hex64()}, 3, now()), ('app.error', 'warning', ${hex64()}, 5, now() - interval '8 days'), ('job.failed', 'critical', ${hex64()}, 1, now())`;
      const after = await systemStatusSql(db);
      expect(after.emails).toEqual({ waiting: before.emails.waiting + 1, failed: before.emails.failed + 1, oldestWaitingAt: "2020-01-01T00:00:00.000Z" });
      expect(after.week).toEqual({ ...before.week, errors: before.week.errors + 3, critical: before.week.critical + 1 });
      expect(after.jobs.length).toBeGreaterThanOrEqual(6);
    });
  });
});

describe("the code search of /admin/seguranca", () => {
  it("also finds an event by its request id", async () => {
    await withRollback(async (tx) => {
      const trace = hex64().slice(0, 32);
      await tx`insert into app.security_events (kind, fingerprint, metadata) values ('app.error', ${hex64()}, ${tx.json({ trace })})`;
      expect(await listSecurityEventsSql(executorFor(tx), parseSecurityFilters({ code: trace }), 10)).toHaveLength(1);
    });
  });
});
