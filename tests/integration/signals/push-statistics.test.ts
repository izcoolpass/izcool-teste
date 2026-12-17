import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformPushSql, schoolPushSql, storePushSql } from "@/modules/statistics/infrastructure/push-sql";
import { windows } from "@/modules/statistics/infrastructure/sql-window";
import { testUserIds } from "../support/auth-users";
import { executorFor } from "../support/counter";
import { sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createPartner, createPartnership, createSchool } from "../support/fixtures";

/**
 * D155 PR 2 — push statistics through the real SQL and its guards (app.is_super_admin, managed_school_ids,
 * owned_partner_ids, which read the JWT subject). Everything rolls back; counts are scoped to the test's own school/store.
 */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

const actAs = (tx: Tx, id: string) => tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: id, role: "authenticated" })}, true), set_config('request.jwt.claim.sub', ${id}, true)`;

async function world(tx: Tx) {
  const [sa, admin, owner, other, student] = users as [string, string, string, string, string];
  for (const id of [sa, admin, owner, other, student]) await createAccount(tx, id);
  await assignRole(tx, sa, "super_admin");
  const school = await createSchool(tx);
  const elsewhere = await createSchool(tx);
  const partner = await createPartner(tx);
  await createPartnership(tx, school, partner);
  await assignRole(tx, admin, "school_admin", { schoolId: school });
  await assignRole(tx, owner, "partner_owner", { partnerId: partner });
  await assignRole(tx, other, "school_admin", { schoolId: elsewhere });
  await createMember(tx, school, { accountId: student });
  const send = async (source: string, over: { school?: string | null; partner?: string | null; delivered?: number } = {}) => {
    const [s] = await tx<{ id: string }[]>`
      insert into app.notification_sends (source, school_id, partner_id, title, recipients, push_queued, devices_targeted, delivered, displayed, clicked)
      values (${source}, ${over.school === undefined ? school : over.school}, ${over.partner ?? null}, 'Teste', 4, 3, 3, ${over.delivered ?? 2}, 1, 1) returning id`;
    return s!.id;
  };
  const offerSend = await send("offer", { partner, delivered: 3 });
  await send("school_notice", { delivered: 2 });
  await send("platform_notice", { school: null, delivered: 1 });
  await tx`insert into app.notifications (account_id, school_id, kind, title, body, send_id, read_at)
           values (${student}, ${school}, 'offer_published'::app.notification_kind, 'Lida', 'Texto', ${offerSend}, now())`;
  await tx`insert into app.push_subscriptions (account_id, endpoint, p256dh, auth_secret)
           values (${student}, 'https://push.test/' || gen_random_uuid(), ${"A".repeat(87)}, ${"B".repeat(22)})`;
  return { sa, admin, owner, other, school, elsewhere, partner };
}

describe("push statistics (D155)", () => {
  it("the super admin sees the sends by source, the inbox reads and the school in the top list", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await actAs(tx, w.sa);
      const only = await platformPushSql(executorFor(tx), windows("30d"), { kind: "escola", id: w.school });
      expect(only.totals).toMatchObject({ sends: 2, delivered: 5, readInInbox: 1 });
      expect(only.sources.find((s) => s.source === "offer")).toMatchObject({ sends: 1, delivered: 3, readInInbox: 1 });
      expect(only.devices).toMatchObject({ devices: 1, accountsWithDevice: 1, activeAccounts: 1 });
      const all = await platformPushSql(executorFor(tx), windows("30d"), null);
      expect(all.totals.sends).toBeGreaterThanOrEqual(3);
      expect(all.topSchools.length).toBeLessThanOrEqual(10);
    }));

  it("anyone but the super admin reads nothing from the platform view, scoped or not", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await actAs(tx, w.admin);
      for (const scope of [null, { kind: "escola" as const, id: w.school }]) {
        const view = await platformPushSql(executorFor(tx), windows("30d"), scope);
        expect(view.totals).toMatchObject({ sends: 0, delivered: 0, readInInbox: 0 });
        expect(view.topSchools).toEqual([]);
        expect(view.devices?.devices ?? 0).toBe(0);
      }
    }));

  it("a school admin reads only its school; another school sees zeros", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await actAs(tx, w.admin);
      const mine = await schoolPushSql(executorFor(tx), windows("30d"), w.school);
      expect(mine.totals).toMatchObject({ sends: 2, delivered: 5 });
      expect(mine.devices?.devices).toBe(1);
      await actAs(tx, w.other);
      const stranger = await schoolPushSql(executorFor(tx), windows("30d"), w.school);
      expect(stranger.totals.sends).toBe(0);
      expect(stranger.devices?.activeAccounts).toBe(0);
    }));

  it("a store owner reads only its offers; others and a school admin get nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await actAs(tx, w.owner);
      const mine = await storePushSql(executorFor(tx), windows("30d"), w.partner);
      expect(mine.sources.map((s) => s.source)).toEqual(["offer", "birthday", "winback"]);
      expect(mine.totals).toMatchObject({ sends: 1, delivered: 3 });
      await actAs(tx, w.admin);
      expect((await storePushSql(executorFor(tx), windows("30d"), w.partner)).totals.sends).toBe(0);
      expect((await platformPushSql(executorFor(tx), windows("30d"), { kind: "loja", id: w.partner })).totals.sends).toBe(0);
    }));
});
