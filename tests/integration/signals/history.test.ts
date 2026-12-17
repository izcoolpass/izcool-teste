import { afterAll, describe, expect, it } from "vitest";
import { memberUsesSql, storeUsesSql } from "@/modules/history/infrastructure/history-queries";
import type { StoreFilters } from "@/modules/history/domain/types";
import { testUserIds } from "../support/auth-users";
import { counterWorld, executorFor, linkDependent, offer, secondSchool, card, type CounterWorld } from "../support/counter";
import { asUser, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember } from "../support/fixtures";

/**
 * Phase 9 histories, through the real queries and under RLS (the caller is the member's or the
 * store owner's own session). Each test builds its world inside a transaction that is rolled back.
 */
afterAll(async () => {
  await sql.end({ timeout: 2 });
});

const SP = "America/Sao_Paulo";
const range = (from: string, to: string, status?: StoreFilters["status"], timeZone = SP): StoreFilters => ({ from, to, timeZone, status });

interface UseSpec {
  w: Pick<CounterWorld, "school" | "partner">;
  benefit: string;
  staff: string;
  member?: { id: string; member_code: string } | null;
  kind?: "student" | "employee" | "dependent" | null;
  at: string;
  saved?: string;
  purchase?: string | null;
  discount?: string;
  status?: "approved" | "cancelled" | "denied";
  courtesy?: boolean;
}

/** One row of `redemptions` with a chosen instant (the counter itself stamps `now()`). */
async function use(tx: Tx, s: UseSpec): Promise<string> {
  const status = s.status ?? "approved";
  const denied = status === "denied";
  const cancelled = status === "cancelled";
  const [row] = await tx<{ id: string }[]>`
    insert into app.redemptions (created_at, school_id, partner_id, benefit_id, member_id, member_kind, member_code, staff_id, method, status, deny_reason,
                                 purchase_amount, discount_amount, saved_amount, value_mode, photo_confirmed, courtesy, courtesy_reason, cancelled_by, cancelled_at, cancel_reason)
    values (${s.at}::timestamptz, ${s.w.school}, ${s.w.partner}, ${denied ? null : s.benefit}, ${s.member?.id ?? null}, ${s.kind === undefined ? "student" : s.kind}::app.member_kind,
            ${s.member?.member_code ?? null}, ${s.staff}, 'member_code', ${status}::app.redemption_status, ${denied ? "foto_pendente" : null}::app.deny_reason,
            ${s.purchase ?? null}, ${s.discount ?? "0"}, ${s.saved ?? "0"}, 'estimated', ${!denied}, ${s.courtesy ?? false}, ${s.courtesy ? "aluno_suspenso" : null}::app.deny_reason,
            ${cancelled ? s.staff : null}, ${cancelled ? s.at : null}::timestamptz, ${cancelled ? "Cliente desistiu" : null})
    returning id`;
  return row!.id;
}

describe("member history (US9.1)", () => {
  it("lists the card's own uses with one aggregate total: dependents, other people, other cards and denied attempts stay out", () =>
    withRollback(async (tx) => {
      const [accountA, accountB] = (await testUserIds()).slice(0, 2) as [string, string];
      await createAccount(tx, accountA);
      await createAccount(tx, accountB);
      const w = await counterWorld(tx);
      const benefit = await offer(tx, w);
      const mine = await card(tx, w.school, { cpf: "11144477735" });
      await tx`update app.members set account_id = ${accountA} where id = ${mine.id}`;
      const dependent = await createMember(tx, w.school, { kind: "dependent" });
      await linkDependent(tx, w.school, mine.id, dependent.id);
      const other = await createMember(tx, w.school, { accountId: accountB });
      const abroad = await secondSchool(tx, w);
      const abroadCard = await createMember(tx, abroad.school, { accountId: accountA });
      const abroadBenefit = await offer(tx, { ...abroad });
      const base = { w, benefit, staff: w.ana.id };

      await use(tx, { ...base, member: mine, at: "2026-11-01T15:00:00Z", saved: "10.00" });
      await use(tx, { ...base, member: mine, at: "2026-11-02T15:00:00Z", saved: "5.50" });
      await use(tx, { ...base, member: mine, at: "2026-11-03T15:00:00Z", saved: "0" }); // a gift: no value
      const cancelled = await use(tx, { ...base, member: mine, at: "2026-11-04T15:00:00Z", saved: "7.00", status: "cancelled" });
      await use(tx, { ...base, member: mine, at: "2026-11-05T15:00:00Z", status: "denied" });
      await use(tx, { ...base, member: dependent, kind: "dependent", at: "2026-11-02T16:00:00Z", saved: "100.00" });
      await use(tx, { ...base, member: other, at: "2026-11-02T17:00:00Z", saved: "100.00" });
      await use(tx, { w: { school: abroad.school, partner: w.partner }, benefit: abroadBenefit, staff: w.ana.id, member: abroadCard, at: "2026-11-02T18:00:00Z", saved: "100.00" });

      const history = await asUser(tx, accountA, (sp) => memberUsesSql(executorFor(sp), { memberId: mine.id, schoolId: w.school }, 20, 0));
      expect(history.usesCount).toBe(3);
      expect(history.totalSavedCents).toBe(1550); // the cancelled 7,00 does not count
      expect(history.listed).toBe(4); // 3 stood, 1 cancelled; the denied attempt is not listed
      expect(history.rows.map((r) => r.status)).toEqual(["cancelled", "approved", "approved", "approved"]); // newest first
      expect(history.rows[0]).toMatchObject({ id: cancelled, savedCents: 700, storeName: expect.any(String), benefitTitle: "Almoço 20%", timeZone: SP });
    }));

  it("pages without changing the totals, and the headline is not a sum over the page", () =>
    withRollback(async (tx) => {
      const account = (await testUserIds())[0]!;
      await createAccount(tx, account);
      const w = await counterWorld(tx);
      const benefit = await offer(tx, w);
      const mine = await card(tx, w.school);
      await tx`update app.members set account_id = ${account} where id = ${mine.id}`;
      for (let day = 1; day <= 5; day++) await use(tx, { w, benefit, staff: w.ana.id, member: mine, at: `2026-10-0${day}T15:00:00Z`, saved: "2.00" });
      const card1 = { memberId: mine.id, schoolId: w.school };
      const second = await asUser(tx, account, (sp) => memberUsesSql(executorFor(sp), card1, 2, 2));
      expect(second.rows.map((r) => r.at.toISOString().slice(0, 10))).toEqual(["2026-10-03", "2026-10-02"]);
      expect([second.usesCount, second.totalSavedCents, second.listed]).toEqual([5, 1000, 5]);
      const past = await asUser(tx, account, (sp) => memberUsesSql(executorFor(sp), card1, 2, 10));
      expect(past.rows).toEqual([]);
    }));

  it("keeps a use listed, with no store or benefício name, once the member's session can no longer read them (D105)", () =>
    withRollback(async (tx) => {
      const account = (await testUserIds())[0]!;
      await createAccount(tx, account);
      const w = await counterWorld(tx);
      const benefit = await offer(tx, w);
      const mine = await card(tx, w.school);
      await tx`update app.members set account_id = ${account} where id = ${mine.id}`;
      await use(tx, { w, benefit, staff: w.ana.id, member: mine, at: "2026-11-01T15:00:00Z", saved: "9.00" });
      await tx`set local session_replication_role = replica`;
      await tx`update app.partnerships set status = 'paused' where id = ${w.partnership}`;
      await tx`update app.benefits set status = 'paused' where id = ${benefit}`;
      await tx`set local session_replication_role = origin`;
      const history = await asUser(tx, account, (sp) => memberUsesSql(executorFor(sp), { memberId: mine.id, schoolId: w.school }, 20, 0));
      expect(history).toMatchObject({ usesCount: 1, totalSavedCents: 900, listed: 1 });
      expect(history.rows[0]).toMatchObject({ storeName: null, benefitTitle: null });
    }));

  it("shows nothing to someone who is not that card's holder", () =>
    withRollback(async (tx) => {
      const [holder, stranger] = (await testUserIds()).slice(0, 2) as [string, string];
      await createAccount(tx, holder);
      await createAccount(tx, stranger);
      const w = await counterWorld(tx);
      const benefit = await offer(tx, w);
      const mine = await card(tx, w.school);
      await tx`update app.members set account_id = ${holder} where id = ${mine.id}`;
      await use(tx, { w, benefit, staff: w.ana.id, member: mine, at: "2026-11-01T15:00:00Z", saved: "9.00" });
      const seen = await asUser(tx, stranger, (sp) => memberUsesSql(executorFor(sp), { memberId: mine.id, schoolId: w.school }, 20, 0));
      expect(seen).toMatchObject({ usesCount: 0, totalSavedCents: 0, listed: 0, rows: [] });
    }));
});

describe("store history (US9.2)", () => {
  async function stores(tx: Tx) {
    const [ownerA, ownerB] = (await testUserIds()).slice(2, 4) as [string, string];
    await createAccount(tx, ownerA);
    await createAccount(tx, ownerB);
    const a = await counterWorld(tx);
    const b = await counterWorld(tx);
    await assignRole(tx, ownerA, "partner_owner", { partnerId: a.partner });
    await assignRole(tx, ownerB, "partner_owner", { partnerId: b.partner });
    return { ownerA, ownerB, a, b, benefitA: await offer(tx, a), benefitB: await offer(tx, b) };
  }

  it("shows an owner only their own store: never another store's uses, even when its id is asked for", () =>
    withRollback(async (tx) => {
      const { ownerA, ownerB, a, b, benefitA, benefitB } = await stores(tx);
      const memberA = await card(tx, a.school);
      const memberB = await card(tx, b.school);
      await use(tx, { w: a, benefit: benefitA, staff: a.ana.id, member: memberA, at: "2026-11-10T15:00:00Z", saved: "9.00", purchase: "45.00", discount: "9.00" });
      await use(tx, { w: b, benefit: benefitB, staff: b.ana.id, member: memberB, at: "2026-11-10T15:00:00Z", saved: "50.00" });
      const f = range("2026-11-01", "2026-11-30");

      const own = await asUser(tx, ownerA, (sp) => storeUsesSql(executorFor(sp), a.partner, f, 50, 0));
      expect(own.rows).toHaveLength(1);
      expect(own.rows[0]).toMatchObject({ attendant: "Ana", memberCode: memberA.member_code, memberKind: "student", purchaseCents: 4500, discountCents: 900, savedCents: 900, benefitTitle: "Almoço 20%" });
      expect(own).toMatchObject({ usesCount: 1, totalSavedCents: 900, listed: 1 });

      const probe = await asUser(tx, ownerB, (sp) => storeUsesSql(executorFor(sp), a.partner, f, 50, 0));
      expect(probe).toMatchObject({ usesCount: 0, totalSavedCents: 0, listed: 0, rows: [] });
    }));

  it("reads the typed days in the given zone: a use at 23:30 São Paulo time on the last day is inside", () =>
    withRollback(async (tx) => {
      const { ownerA, a, benefitA } = await stores(tx);
      const base = { w: a, benefit: benefitA, staff: a.ana.id, saved: "1.00" };
      await use(tx, { ...base, at: "2026-11-16T02:30:00Z" }); // 23:30 on the 15th in São Paulo
      await use(tx, { ...base, at: "2026-11-16T03:00:00Z" }); // 00:00 on the 16th
      await use(tx, { ...base, at: "2026-11-14T03:00:00Z" }); // 00:00 on the 14th
      await use(tx, { ...base, at: "2026-11-14T02:59:00Z" }); // 23:59 on the 13th
      const run = (f: StoreFilters) => asUser(tx, ownerA, (sp) => storeUsesSql(executorFor(sp), a.partner, f, 50, 0));
      expect((await run(range("2026-11-14", "2026-11-15"))).rows.map((r) => r.at.toISOString())).toEqual(["2026-11-16T02:30:00.000Z", "2026-11-14T03:00:00.000Z"]);
      // The same two days read in UTC are a different window: the zone parameter is what decides.
      expect((await run(range("2026-11-14", "2026-11-15", undefined, "UTC"))).rows.map((r) => r.at.toISOString())).toEqual(["2026-11-14T03:00:00.000Z", "2026-11-14T02:59:00.000Z"]);
    }));

  it("filters by status for the list but keeps the summary of the whole range; denied attempts never show", () =>
    withRollback(async (tx) => {
      const { ownerA, a, benefitA } = await stores(tx);
      const base = { w: a, benefit: benefitA, staff: a.ana.id };
      await use(tx, { ...base, at: "2026-11-10T15:00:00Z", saved: "10.00" });
      await use(tx, { ...base, at: "2026-11-11T15:00:00Z", saved: "20.00", courtesy: true });
      await use(tx, { ...base, at: "2026-11-12T15:00:00Z", saved: "5.00", status: "cancelled" });
      await use(tx, { ...base, at: "2026-11-13T15:00:00Z", status: "denied", member: null });
      const run = (status?: StoreFilters["status"]) => asUser(tx, ownerA, (sp) => storeUsesSql(executorFor(sp), a.partner, range("2026-11-01", "2026-11-30", status), 50, 0));
      const all = await run();
      expect([all.usesCount, all.totalSavedCents, all.listed]).toEqual([2, 3000, 3]);
      expect(all.rows.map((r) => [r.status, r.courtesy])).toEqual([["cancelled", false], ["approved", true], ["approved", false]]);
      expect(all.rows[0]).toMatchObject({ cancelReason: "Cliente desistiu" });
      const cancelled = await run("cancelled");
      expect([cancelled.usesCount, cancelled.totalSavedCents, cancelled.listed, cancelled.rows.length]).toEqual([2, 3000, 1, 1]);
    }));

  it("lists a use whose member was erased (D58) with no code and no kind, and every school's own clock", () =>
    withRollback(async (tx) => {
      const { ownerA, a, benefitA } = await stores(tx);
      const manaus = await secondSchool(tx, a, { timeZone: "America/Manaus" });
      const manausBenefit = await offer(tx, manaus);
      await use(tx, { w: a, benefit: benefitA, staff: a.bia.id, member: null, kind: null, at: "2026-11-10T15:00:00Z", saved: "4.00" });
      await use(tx, { w: manaus, benefit: manausBenefit, staff: a.ana.id, member: await card(tx, manaus.school), at: "2026-11-09T15:00:00Z", saved: "1.00" });
      const history = await asUser(tx, ownerA, (sp) => storeUsesSql(executorFor(sp), a.partner, range("2026-11-01", "2026-11-30"), 50, 0));
      expect(history.rows[0]).toMatchObject({ memberCode: null, memberKind: null, attendant: "Bia", timeZone: SP });
      expect(history.rows[1]).toMatchObject({ timeZone: "America/Manaus", attendant: "Ana" });
    }));

  it("never reads more rows than asked for, whatever the range holds", () =>
    withRollback(async (tx) => {
      const { ownerA, a, benefitA } = await stores(tx);
      for (let i = 1; i <= 7; i++) await use(tx, { w: a, benefit: benefitA, staff: a.ana.id, at: `2026-11-0${i}T15:00:00Z`, saved: "1.00", member: null, kind: null });
      const page = await asUser(tx, ownerA, (sp) => storeUsesSql(executorFor(sp), a.partner, range("2026-11-01", "2026-11-30"), 3, 0));
      expect(page.rows).toHaveLength(3);
      expect(page.listed).toBe(7);
      expect(page.rows.map((r) => r.id)).toHaveLength(new Set(page.rows.map((r) => r.id)).size);
    }));
});
