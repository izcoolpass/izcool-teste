import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ownStatisticsSql, statisticsSql } from "@/modules/statistics/infrastructure/statistics-sql";
import { testUserIds } from "../support/auth-users";
import { card, counterWorld, executorFor, offer, type CounterWorld } from "../support/counter";
import { sql, withRollback, type Tx } from "../support/db";
import { createAccount, createMember, createNetwork } from "../support/fixtures";

/** D151 (health score, business block) and D152 (NPS shown only from 5 answers), through the real SQL. */

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

async function answers(tx: Tx, w: Pick<CounterWorld, "school" | "partner">, scores: number[]) {
  for (const score of scores) {
    await tx`insert into app.nps_responses (partner_id, school_id, score, answered_at) values (${w.partner}, ${w.school}, ${score}, now())`;
  }
}

describe("NPS (D152)", () => {
  it("shows a store its NPS only from 5 answers: promoters minus detractors over the answers", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      await answers(tx, w, [10, 10, 9, 3]);
      expect((await ownStatisticsSql(executorFor(tx), "30d", { kind: "loja", id: w.partner }))!.nps).toEqual([]);
      await answers(tx, w, [7]);
      const own = (await ownStatisticsSql(executorFor(tx), "30d", { kind: "loja", id: w.partner }))!;
      // 3 promoters (10, 10, 9), 1 detractor (3), 1 passive (7) of 5: (3 - 1) / 5 = +40.
      expect(own.nps).toEqual([{ id: w.partner, name: expect.stringMatching(/^Loja /), answers: 5, score: 40 }]);
    }));

  it("does not count unanswered questions or answers older than the period", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      await answers(tx, w, [10, 10, 10, 10]);
      await tx`insert into app.nps_responses (partner_id, school_id) values (${w.partner}, ${w.school})`;
      await tx`insert into app.nps_responses (partner_id, school_id, score, answered_at) values (${w.partner}, ${w.school}, 10, now() - interval '45 days')`;
      expect((await ownStatisticsSql(executorFor(tx), "30d", { kind: "loja", id: w.partner }))!.nps).toEqual([]);
      expect((await ownStatisticsSql(executorFor(tx), "90d", { kind: "loja", id: w.partner }))!.nps).toMatchObject([{ answers: 5, score: 100 }]);
    }));

  it("a school sees its stores, only with its own members' answers; the admin sees them per store", () =>
    withRollback(async (tx) => {
      const a = await counterWorld(tx);
      const b = await counterWorld(tx);
      await answers(tx, a, [10, 9, 8, 7, 6]);
      // The same school's store answered by another school's members must not mix into school A's numbers.
      await tx`insert into app.partnerships (school_id, partner_id, status) values (${b.school}, ${a.partner}, 'active')`;
      await answers(tx, { school: b.school, partner: a.partner }, [0, 0, 0, 0, 0]);
      const school = (await ownStatisticsSql(executorFor(tx), "30d", { kind: "escola", id: a.school }))!;
      expect(school.nps.map((r) => [r.id, r.answers, r.score])).toEqual([[a.partner, 5, 20]]);
      const admin = (await statisticsSql(executorFor(tx), "30d", { kind: "loja", id: a.partner }))!;
      expect(admin.nps.map((r) => [r.id, r.answers, r.score])).toEqual([[a.partner, 10, -40]]);
    }));
});

describe("health score (D151)", () => {
  async function world(tx: Tx) {
    const w = await counterWorld(tx);
    const benefit = await offer(tx, w);
    const [account] = users as [string];
    await createAccount(tx, account);
    const activated = await createMember(tx, w.school, { accountId: account });
    await tx`update app.accounts set last_seen_at = now() where id = ${account}`;
    await card(tx, w.school);
    for (let i = 0; i < 2; i++) {
      await tx`
        insert into app.redemptions (school_id, partner_id, benefit_id, member_id, member_kind, staff_id, method, status, saved_amount, photo_confirmed)
        values (${w.school}, ${w.partner}, ${benefit}, ${activated.id}, 'student', ${w.ana.id}, 'member_code', 'approved', 5, true)`;
    }
    return w;
  }

  it("scores one school from its four components and leaves a store without a score", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const school = (await statisticsSql(executorFor(tx), "30d", { kind: "escola", id: w.school }))!.health!.school!;
      // 2 active cards: 1 activated and seen (12.5 -> 13), 1 of 1 partnership used (25), 2 uses / 2 cards = 1 per card of 2 (12.5 -> 13).
      expect(school.health).toEqual({ total: 64, components: { activation: 13, engagement: 13, partners: 25, usage: 13 }, band: "attention" });
      expect((await statisticsSql(executorFor(tx), "30d", { kind: "loja", id: w.partner }))!.health).toBeNull();
    }));

  it("ranks a network's schools lowest first and counts the ones with no active card apart", () =>
    withRollback(async (tx) => {
      const networkId = await createNetwork(tx);
      const healthy = await world(tx);
      const empty = await counterWorld(tx);
      const idle = await counterWorld(tx);
      await card(tx, idle.school);
      await tx`update app.schools set network_id = ${networkId} where id in (${healthy.school}, ${empty.school}, ${idle.school})`;
      const { health } = (await statisticsSql(executorFor(tx), "30d", { kind: "rede", id: networkId }))!;
      expect(health!.ranking.map((r) => r.id)).toEqual([idle.school, healthy.school]);
      expect(health!.ranking[0]!.health!.total).toBeLessThan(health!.ranking[1]!.health!.total);
      expect(health!.withoutData).toBe(1);
      expect(health!.school).toBeNull();
    }));
});

describe("business block (D151)", () => {
  const dec = (n: number) => n.toFixed(2);

  it("is only for the platform view, never for one client", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      expect((await statisticsSql(executorFor(tx), "30d", { kind: "escola", id: w.school }))!.business).toBeNull();
      expect((await statisticsSql(executorFor(tx), "30d", null))!.business).not.toBeNull();
    }));

  it("normalises cycles, ignores trials, counts overdue and the plans' forecast, as differences from the baseline", () =>
    withRollback(async (tx) => {
      const before = (await statisticsSql(executorFor(tx), "30d", null))!.business!;
      const w = await counterWorld(tx);
      const [payer] = users as [string];
      await createAccount(tx, payer);
      const [plan] = await tx<{ id: string }[]>`
        insert into app.subscriptions (kind, school_id, amount, cycle, status) values ('school_plan', ${w.school}, ${dec(600)}, 'semester', 'active') returning id`;
      await tx`insert into app.subscriptions (kind, school_id, amount, cycle, status) values ('school_plan', ${w.school}, ${dec(999)}, 'monthly', 'trialing')`;
      await tx`insert into app.subscriptions (kind, school_id, amount, cycle, status, cancelled_at) values ('school_plan', ${w.school}, ${dec(50)}, 'monthly', 'canceled', now() - interval '3 days')`;
      await tx`insert into app.subscriptions (kind, school_id, payer_account_id, amount, cycle, status) values ('dependent_pack', ${w.school}, ${payer}, ${dec(89.9)}, 'yearly', 'past_due')`;
      await tx`insert into app.payments (subscription_id, gateway_payment_id, amount, status, due_date) values (${plan!.id}, ${`pay-${Date.now()}`}, ${dec(30)}, 'overdue', current_date)`;
      const [price] = await tx<{ monthly_price: string }[]>`select p.monthly_price from app.schools s join app.plans p on p.id = s.plan_id where s.id = ${w.school}`;
      const after = (await statisticsSql(executorFor(tx), "30d", null))!.business!;
      expect(after.subscriptions - before.subscriptions).toBe(4);
      // Cycles are normalised on the group sum, so a baseline that is not a multiple of 6 or 12 can move the result by a cent.
      expect(Math.abs(after.mrrCents - before.mrrCents - (10000 + 749))).toBeLessThanOrEqual(1);
      expect(Math.abs(after.arrCents - before.arrCents - 12 * (10000 + 749))).toBeLessThanOrEqual(12);
      expect(Math.abs(after.dependentPackCents - before.dependentPackCents - 749)).toBeLessThanOrEqual(1);
      expect(after.churn.canceled - before.churn.canceled).toBe(1);
      expect(after.overdue.count - before.overdue.count).toBe(1);
      expect(after.overdue.cents - before.overdue.cents).toBe(3000);
      expect(after.forecast.schools - before.forecast.schools).toBe(1);
      expect(after.forecast.cents - before.forecast.cents).toBe(Math.round(Number(price!.monthly_price) * 100));
    }));
});
