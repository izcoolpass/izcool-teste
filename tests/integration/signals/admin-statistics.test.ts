import { afterAll, describe, expect, it } from "vitest";
import { adminStatistics } from "@/modules/statistics/application/statistics";
import type { StatisticsActor, StatisticsStore } from "@/modules/statistics/application/ports";
import { holdsScopeSql, isSuperAdminSql, ownStatisticsSql, statisticsSql } from "@/modules/statistics/infrastructure/statistics-sql";
import { testUserIds } from "../support/auth-users";
import { card, counterWorld, executorFor, offer, type CounterWorld } from "../support/counter";
import { sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createNetwork } from "../support/fixtures";

/** D141 aggregates, through the real SQL. Each test builds its world inside a transaction that is rolled back. */
afterAll(() => sql.end({ timeout: 2 }));

async function addUse(tx: Tx, w: CounterWorld, benefit: string, o: { status?: "approved" | "cancelled"; saved?: string; courtesy?: boolean; daysAgo?: number } = {}) {
  const status = o.status ?? "approved";
  await tx`
    insert into app.redemptions (created_at, school_id, partner_id, benefit_id, member_kind, staff_id, method, status, saved_amount, photo_confirmed, courtesy, courtesy_reason, cancelled_by, cancelled_at, cancel_reason)
    values (now() - make_interval(days => ${o.daysAgo ?? 0}), ${w.school}, ${w.partner}, ${benefit}, 'student', ${w.ana.id}, 'member_code', ${status}::app.redemption_status, ${o.saved ?? "10"}, true,
            ${o.courtesy ?? false}, ${o.courtesy ? "aluno_suspenso" : null}::app.deny_reason,
            ${status === "cancelled" ? w.ana.id : null}, (case when ${status} = 'cancelled' then now() end), ${status === "cancelled" ? "Cliente desistiu" : null})`;
}

/** Two schools of one network, one store each. School A: 3 uses (one a courtesy) + 1 cancelled + 1 in the previous period; school B: 1 use. */
async function world(tx: Tx) {
  const networkId = await createNetwork(tx);
  const a = await counterWorld(tx);
  const b = await counterWorld(tx);
  await tx`update app.schools set network_id = ${networkId} where id in (${a.school}, ${b.school})`;
  const offerA = await offer(tx, a, { title: "Oferta A" });
  const offerB = await offer(tx, b, { title: "Oferta B" });
  await addUse(tx, a, offerA, { saved: "10.50" });
  await addUse(tx, a, offerA, { saved: "4.50" });
  await addUse(tx, a, offerA, { saved: "0", courtesy: true });
  await addUse(tx, a, offerA, { status: "cancelled", saved: "99" });
  await addUse(tx, a, offerA, { saved: "20", daysAgo: 40 });
  await addUse(tx, b, offerB, { saved: "7" });
  const [accountId] = await testUserIds();
  await createAccount(tx, accountId!);
  await card(tx, a.school);
  await createMember(tx, a.school, { accountId: accountId! });
  return { networkId, a, b, offerA, offerB };
}

describe("admin statistics (D141)", () => {
  it("refuses a caller that is not a super admin, in the use case and inside the transaction", () =>
    withRollback(async (tx) => {
      const [id] = await testUserIds();
      await createAccount(tx, id!);
      expect(await isSuperAdminSql(executorFor(tx), id!)).toBe(false);
      await assignRole(tx, id!, "super_admin");
      expect(await isSuperAdminSql(executorFor(tx), id!)).toBe(true);
      const store: StatisticsStore = { read: async () => "forbidden", readOwn: async () => "forbidden" };
      const actor: StatisticsActor = { accountId: id!, isSuperAdmin: false };
      expect(await adminStatistics({ store }, actor, {})).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    }));

  it("counts a network's two schools: approved only, courtesies, savings and the previous period", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const stats = await statisticsSql(executorFor(tx), "30d", { kind: "rede", id: w.networkId });
      expect(stats).not.toBeNull();
      expect(stats!.clients).toBeNull();
      expect(stats!.usage.uses).toEqual({ current: 4, previous: 1 });
      expect(stats!.usage.courtesies).toEqual({ current: 1, previous: 0 });
      expect(stats!.usage.savedCents).toEqual({ current: 2200, previous: 2000 });
      expect(stats!.cards).toEqual({ active: 2, activated: 1, withPhoto: 1 });
    }));

  it("a school scope leaves the other school out, a store scope only its own uses", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const school = await statisticsSql(executorFor(tx), "30d", { kind: "escola", id: w.a.school });
      expect(school!.usage.uses.current).toBe(3);
      expect(school!.ranking.schools.map((r) => r.id)).toEqual([w.a.school]);
      const store = await statisticsSql(executorFor(tx), "30d", { kind: "loja", id: w.b.partner });
      expect(store!.usage.uses).toEqual({ current: 1, previous: 0 });
      expect(store!.scopeName).toMatch(/^Loja /);
      expect(store!.ranking.stores.map((r) => r.id)).toEqual([w.b.partner]);
    }));

  it("ranks schools, stores and offers by approved uses, best first, with the store named on an offer", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const { ranking } = (await statisticsSql(executorFor(tx), "30d", { kind: "rede", id: w.networkId }))!;
      expect(ranking.schools.map((r) => [r.id, r.uses])).toEqual([[w.a.school, 3], [w.b.school, 1]]);
      expect(ranking.stores.map((r) => [r.id, r.uses])).toEqual([[w.a.partner, 3], [w.b.partner, 1]]);
      expect(ranking.offers.map((r) => [r.name, r.uses])).toEqual([["Oferta A", 3], ["Oferta B", 1]]);
      expect(ranking.offers[0]!.detail).toMatch(/^Loja /);
    }));

  it("counts partnerships and offers waiting for approval, and answers null for a client that does not exist", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.benefits set approval_status = 'pending' where id = ${w.offerB}`;
      await tx`update app.partnerships set status = 'paused' where id = ${w.b.partnership}`;
      const stats = await statisticsSql(executorFor(tx), "7d", { kind: "escola", id: w.b.school });
      expect(stats!.partnerships).toMatchObject({ paused: 1, pendingOffers: 1 });
      expect(await statisticsSql(executorFor(tx), "mes", { kind: "rede", id: "00000000-0000-4000-8000-00000000dead" })).toBeNull();
    }));
});

describe("partnership pause history (D142)", () => {
  it("every status change writes a history row in the same transaction, store-level ones included", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await tx`update app.partnerships set status = 'paused' where id = ${w.a.partnership}`;
      await tx`update app.partnerships set status = 'active' where id = ${w.a.partnership}`;
      const rows = await tx`select status, previous, school_id from app.partnership_status_history
                             where partnership_id = ${w.a.partnership} order by changed_at`;
      expect(rows.slice(-2)).toEqual([
        { status: "paused", previous: "active", school_id: w.a.school },
        { status: "active", previous: "paused", school_id: w.a.school },
      ]);
      await tx`select set_config('app.partner_status_change', 'allowed', true)`;
      await tx`update app.partners set status = 'paused' where id = ${w.b.partner}`;
      const [store] = await tx`select status, previous, partnership_id from app.partnership_status_history
                                where partner_id = ${w.b.partner} and partnership_id is null`;
      expect(store).toEqual({ status: "paused", previous: "active", partnership_id: null });
    }));

  it("counts resumes and the average pause, and splits stores paused everywhere from paused in some schools", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      // Store A is also a partner of school B, so it can be paused in one school and active in the other.
      await tx`insert into app.partnerships (school_id, partner_id, status) values (${w.b.school}, ${w.a.partner}, 'pending')`;
      await tx`update app.partnerships set status = 'active' where school_id = ${w.b.school} and partner_id = ${w.a.partner}`;
      await tx`update app.partnerships set status = 'paused' where id = ${w.a.partnership}`;
      await tx`update app.partnerships set status = 'active' where id = ${w.a.partnership}`;
      // The pause lasted 2 days: move its opening row back.
      await tx`update app.partnership_status_history set changed_at = now() - interval '2 days'
                where partnership_id = ${w.a.partnership} and status = 'paused'`;
      await tx`update app.partnerships set status = 'paused' where id = ${w.a.partnership}`;
      await tx`update app.partnerships set status = 'paused' where id = ${w.b.partnership}`;
      const { pauses } = (await statisticsSql(executorFor(tx), "30d", { kind: "rede", id: w.networkId }))!;
      expect(pauses.resumed).toBe(1);
      expect(Math.round(pauses.avgPauseSeconds! / 3600)).toBe(48);
      expect(pauses.pausedSomewhere).toBe(1); // store A: paused in school A, active in school B
      expect(pauses.pausedEverywhere).toBe(1); // store B: its only partnership is paused
      expect(pauses.pausedNow.map((r) => r.id).sort()).toEqual([w.a.partnership, w.b.partnership].sort());
      expect(pauses.pausedNow[0]!.since).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    }));

  it("sessions cannot read the history", () =>
    withRollback(async (tx) => {
      const [row] = await tx`select has_table_privilege('authenticated', 'app.partnership_status_history', 'select') as can`;
      expect(row).toEqual({ can: false });
    }));
});

describe("own statistics of a school or a store (backlog item 3)", () => {
  it("re-checks the role behind the scope: a school role holds its school only, the owner its store only", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      // The world already uses the first test user as a member's account.
      const [, schoolUser, owner] = await testUserIds();
      await createAccount(tx, schoolUser!);
      await createAccount(tx, owner!);
      await assignRole(tx, schoolUser!, "school_staff", { schoolId: w.a.school });
      await assignRole(tx, owner!, "partner_owner", { partnerId: w.b.partner });
      const x = executorFor(tx);
      expect(await holdsScopeSql(x, schoolUser!, { kind: "escola", id: w.a.school })).toBe(true);
      expect(await holdsScopeSql(x, schoolUser!, { kind: "escola", id: w.b.school })).toBe(false);
      expect(await holdsScopeSql(x, owner!, { kind: "loja", id: w.b.partner })).toBe(true);
      expect(await holdsScopeSql(x, owner!, { kind: "loja", id: w.a.partner })).toBe(false);
      expect(await holdsScopeSql(x, schoolUser!, { kind: "rede", id: w.networkId })).toBe(false);
    }));

  it("a store gets its uses, top attendants and when uses happen, and never card counts", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const own = (await ownStatisticsSql(executorFor(tx), "30d", { kind: "loja", id: w.a.partner }))!;
      expect(own.cards).toBeNull();
      expect(own.dependents).toBeNull();
      expect(own.usage.uses).toEqual({ current: 3, previous: 1 });
      expect(own.ranking.staff.map((r) => [r.name, r.uses])).toEqual([["Ana", 3]]);
      expect(own.ranking.schools.map((r) => r.id)).toEqual([w.a.school]);
      expect(own.rhythm!.byWeekday.reduce((a, b) => a + b, 0)).toBe(3);
      expect(own.rhythm!.byBand.reduce((a, b) => a + b, 0)).toBe(3);
    }));

  it("a school gets its cards, uses and top stores, and no attendants", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const own = (await ownStatisticsSql(executorFor(tx), "30d", { kind: "escola", id: w.a.school }))!;
      // Same school A as the network test: the photo card plus the card with a login.
      expect(own.cards).toEqual({ active: 2, activated: 1, withPhoto: 1 });
      expect(own.usage.uses.current).toBe(3);
      expect(own.ranking.stores.map((r) => r.id)).toEqual([w.a.partner]);
      expect([own.ranking.staff, own.rhythm]).toEqual([[], null]);
      // D144: no dependents in this world. The world's uses carry no member_id, so neither side counts them.
      expect(own.dependents).toEqual({ enabled: false, active: 0, pending: 0, free: 0, paid: 0, usage: { dependents: { uses: 0, savedCents: 0 }, holders: { uses: 0, savedCents: 0 } } });
    }));
});
