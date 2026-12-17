import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testUserIds } from "../support/auth-users";
import { asUser, attempt, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createSchool } from "../support/fixtures";

/**
 * D157 — support mode windows. Everything is guarded by is_super_admin() and acts on the caller's own row.
 * The TEST database keeps audit history, so audit counts are scoped to the rows of THIS test (entity_id = target, actor = admin).
 */

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await sql.end({ timeout: 2 });
});

const SESSION = "11111111-1111-4111-8111-111111111111";
const OTHER_SESSION = "22222222-2222-4222-8222-222222222222";
const REASON = "Conferir o que a pessoa vê na carteirinha";

async function world(tx: Tx) {
  const [admin, admin2, student, outsider, boss] = users as [string, string, string, string, string];
  for (const id of [admin, admin2, student, outsider, boss]) await createAccount(tx, id);
  const school = await createSchool(tx);
  await assignRole(tx, admin, "super_admin");
  await assignRole(tx, admin2, "super_admin");
  await createMember(tx, school, { accountId: student });
  return { admin, admin2, student, outsider, boss };
}

const start = (tx: Tx, as: string, target: string, session = SESSION) =>
  asUser(tx, as, (sp) => sp<{ id: string }[]>`select app.impersonation_start(${target}::uuid, 'c:abc', ${session}::uuid, ${REASON}) as id`).then((r) => r[0]!.id);

const check = (tx: Tx, as: string, id: string, session = SESSION) =>
  asUser(tx, as, (sp) => sp<{ target_account_id: string; profile_key: string }[]>`select * from app.impersonation_check(${id}::uuid, ${session}::uuid, '/carteirinha')`);

const audit = (tx: Tx, admin: string, target: string, action: string) =>
  tx<{ n: number }[]>`select count(*)::int as n from app.audit_logs where actor_account_id = ${admin} and entity_id = ${target} and action = ${action}`.then((r) => r[0]!.n);

describe("impersonation_start", () => {
  it("opens a 30 minute window and audits it with the reason", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = await start(tx, w.admin, w.student);
      const [row] = await tx<{ minutes: number; admin_account_id: string }[]>`select extract(epoch from expires_at - started_at)::int / 60 as minutes, admin_account_id from app.impersonation_sessions where id = ${id}`;
      expect(row).toEqual({ minutes: 30, admin_account_id: w.admin });
      expect(await audit(tx, w.admin, w.student, "impersonation.start")).toBe(1);
      const [log] = await tx<{ justification: string }[]>`select justification from app.audit_logs where actor_account_id = ${w.admin} and entity_id = ${w.student} and action = 'impersonation.start'`;
      expect(log?.justification).toBe(REASON);
    }));

  it("refuses non admins, another admin, oneself, a suspended account and a short reason", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(attempt(tx, (sp) => start(sp, w.outsider, w.student)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, (sp) => start(sp, w.admin, w.admin2)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, (sp) => start(sp, w.admin, w.admin)), PERMISSION_DENIED);
      await tx`update app.accounts set status = 'suspended' where id = ${w.boss}`;
      await expectPgError(attempt(tx, (sp) => start(sp, w.admin, w.boss)), PERMISSION_DENIED);
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.admin, (s) => s`select app.impersonation_start(${w.student}::uuid, 'c:abc', ${SESSION}::uuid, 'curto')`)), "22023");
    }));

  it("replaces the open window: one open row per admin, the old one ends as replaced", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const first = await start(tx, w.admin, w.student);
      const second = await start(tx, w.admin, w.boss);
      const rows = await tx<{ id: string; end_reason: string | null }[]>`select id, end_reason from app.impersonation_sessions where admin_account_id = ${w.admin}`;
      expect(rows.find((r) => r.id === first)?.end_reason).toBe("replaced");
      expect(rows.find((r) => r.id === second)?.end_reason).toBeNull();
      expect(await audit(tx, w.admin, w.student, "impersonation.end")).toBe(1);
    }));
});

describe("impersonation_check", () => {
  it("returns the window and audits the page; another admin or another session gets nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = await start(tx, w.admin, w.student);
      expect(await check(tx, w.admin, id)).toMatchObject([{ target_account_id: w.student, profile_key: "c:abc" }]);
      expect(await audit(tx, w.admin, w.student, "impersonation.view")).toBe(1);
      expect(await check(tx, w.admin2, id)).toEqual([]);
      expect(await check(tx, w.admin, id, OTHER_SESSION)).toEqual([]);
      await expectPgError(attempt(tx, (sp) => check(sp, w.outsider, id)), PERMISSION_DENIED);
    }));

  it("ends an expired window as expired", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = await start(tx, w.admin, w.student);
      await tx`update app.impersonation_sessions set started_at = now() - interval '31 minutes', expires_at = now() - interval '1 minute' where id = ${id}`;
      expect(await check(tx, w.admin, id)).toEqual([]);
      const [row] = await tx<{ end_reason: string }[]>`select end_reason from app.impersonation_sessions where id = ${id}`;
      expect(row?.end_reason).toBe("expired");
      expect(await audit(tx, w.admin, w.student, "impersonation.end")).toBe(1);
    }));

  it("ends the window as invalid when the target is no longer active", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = await start(tx, w.admin, w.student);
      await tx`update app.accounts set status = 'suspended' where id = ${w.student}`;
      expect(await check(tx, w.admin, id)).toEqual([]);
      const [row] = await tx<{ end_reason: string }[]>`select end_reason from app.impersonation_sessions where id = ${id}`;
      expect(row?.end_reason).toBe("invalid");
    }));
});

describe("impersonation_end", () => {
  it("ends the caller's own window once, idempotently; another admin cannot end it", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const id = await start(tx, w.admin, w.student);
      await asUser(tx, w.admin2, (sp) => sp`select app.impersonation_end(${id}::uuid)`);
      expect((await tx`select 1 from app.impersonation_sessions where id = ${id} and ended_at is null`).length).toBe(1);
      await asUser(tx, w.admin, (sp) => sp`select app.impersonation_end(${id}::uuid)`);
      await asUser(tx, w.admin, (sp) => sp`select app.impersonation_end(${id}::uuid)`);
      expect(await audit(tx, w.admin, w.student, "impersonation.end")).toBe(1);
      expect(await check(tx, w.admin, id)).toEqual([]);
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.outsider, (s) => s`select app.impersonation_end(${id}::uuid)`)), PERMISSION_DENIED);
    }));

  it("keeps the table out of reach of sessions", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.admin, (s) => s`select * from app.impersonation_sessions`)), PERMISSION_DENIED);
    }));
});
