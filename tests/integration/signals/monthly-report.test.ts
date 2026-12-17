import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ReportStore } from "@/modules/statistics/application/ports";
import { monthlyReport } from "@/modules/statistics/application/report";
import { queueNoticesSql } from "@/modules/statistics/infrastructure/report-notices-sql";
import { renderReportPdf } from "@/modules/statistics/infrastructure/report-pdf";
import { holdsScopeSql, ownStatisticsSql } from "@/modules/statistics/infrastructure/statistics-sql";
import { testUserIds } from "../support/auth-users";
import { counterWorld, executorFor, offer, type CounterWorld } from "../support/counter";
import { sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember } from "../support/fixtures";

/** D153 — the report reads one whole month in São Paulo time for the caller's own client; the day-1 notices are idempotent. */

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

async function useAt(tx: Tx, w: CounterWorld, benefit: string, memberId: string, at: string, saved = "10") {
  await tx`
    insert into app.redemptions (created_at, school_id, partner_id, benefit_id, member_id, member_kind, staff_id, method, status, saved_amount, photo_confirmed)
    values (${at}::timestamptz, ${w.school}, ${w.partner}, ${benefit}, ${memberId}, 'student', ${w.ana.id}, 'member_code', 'approved', ${saved}, true)`;
}

describe("the month window (São Paulo time)", () => {
  it("counts a use at 23:30 on the last day in October and one at 00:30 on 1 November in different months", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const benefit = await offer(tx, w);
      const ana = await createMember(tx, w.school, {});
      const bia = await createMember(tx, w.school, {});
      await useAt(tx, w, benefit, ana.id, "2026-10-31T23:30:00-03:00", "10.50");
      await useAt(tx, w, benefit, ana.id, "2026-10-05T12:00:00-03:00", "4.50");
      await useAt(tx, w, benefit, bia.id, "2026-11-01T00:30:00-03:00", "7");
      await useAt(tx, w, benefit, bia.id, "2026-09-20T12:00:00-03:00", "3");
      const scope = { kind: "loja" as const, id: w.partner };
      const october = (await ownStatisticsSql(executorFor(tx), { month: "2026-10" }, scope))!;
      expect(october.usage.uses).toEqual({ current: 2, previous: 1 });
      expect(october.usage.savedCents).toEqual({ current: 1500, previous: 300 });
      expect(october.customers).toBe(1);
      const november = (await ownStatisticsSql(executorFor(tx), { month: "2026-11" }, scope))!;
      expect(november.usage.uses).toEqual({ current: 1, previous: 2 });
      expect(november.customers).toBe(1);
      expect(november.ranking.offers.map((r) => r.uses)).toEqual([1]);
      expect(november.rhythm!.byBand.reduce((a, b) => a + b, 0)).toBe(1);
    }));

  it("a school gets its own cards, uses and top stores for the month, and no customers count", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const benefit = await offer(tx, w);
      const ana = await createMember(tx, w.school, {});
      await useAt(tx, w, benefit, ana.id, "2026-10-15T12:00:00-03:00");
      const own = (await ownStatisticsSql(executorFor(tx), { month: "2026-10" }, { kind: "escola", id: w.school }))!;
      expect([own.usage.uses.current, own.customers, own.ranking.stores.map((r) => r.id)]).toEqual([1, null, [w.partner]]);
      expect(own.cards!.active).toBe(1);
    }));
});

describe("who may download", () => {
  async function world(tx: Tx) {
    const [owner, intruder] = users as [string, string];
    await createAccount(tx, owner);
    await createAccount(tx, intruder);
    const mine = await counterWorld(tx);
    const theirs = await counterWorld(tx);
    await assignRole(tx, owner, "partner_owner", { partnerId: mine.partner });
    await assignRole(tx, intruder, "partner_owner", { partnerId: theirs.partner });
    return { owner, intruder, mine, theirs };
  }

  const reportStore = (tx: Tx): ReportStore => ({
    readOwnMonth: async (actor, month) => ((await holdsScopeSql(executorFor(tx), actor.accountId, actor.scope)) ? ((await ownStatisticsSql(executorFor(tx), { month }, actor.scope)) ?? "forbidden") : "forbidden"),
    queueNotices: (notice) => queueNoticesSql(executorFor(tx), notice),
  });
  const deps = (tx: Tx) => ({ store: reportStore(tx), limiter: { hit: async () => ({ allowed: true, retryAfterSeconds: 0 }) }, render: renderReportPdf, now: () => new Date("2026-11-30T15:00:00Z") });

  it("the role check holds for the owner's own store and for no other", () =>
    withRollback(async (tx) => {
      const { owner, mine, theirs } = await world(tx);
      expect(await holdsScopeSql(executorFor(tx), owner, { kind: "loja", id: mine.partner })).toBe(true);
      expect(await holdsScopeSql(executorFor(tx), owner, { kind: "loja", id: theirs.partner })).toBe(false);
      expect(await holdsScopeSql(executorFor(tx), owner, { kind: "escola", id: mine.school })).toBe(false);
    }));

  it("returns a PDF for the owner's store and refuses a scope the account does not hold or a revoked role", () =>
    withRollback(async (tx) => {
      const { owner, intruder, mine, theirs } = await world(tx);
      const ok = await monthlyReport(deps(tx), { accountId: owner, scope: { kind: "loja", id: mine.partner } }, "loja", { mes: "2026-10" });
      expect(ok).toMatchObject({ success: true, data: { filename: "relatorio-2026-10.pdf" } });
      if (ok.success) expect(Buffer.from(ok.data.pdf.subarray(0, 5)).toString("latin1")).toBe("%PDF-");
      // A profile claiming another store's id still has to hold it.
      expect(await monthlyReport(deps(tx), { accountId: intruder, scope: { kind: "loja", id: mine.partner } }, "loja", { mes: "2026-10" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
      expect(await monthlyReport(deps(tx), { accountId: intruder, scope: { kind: "loja", id: theirs.partner } }, "loja", { mes: "2026-10" })).toMatchObject({ success: true });
      await tx`update app.role_assignments set status = 'revoked' where account_id = ${owner}`;
      expect(await monthlyReport(deps(tx), { accountId: owner, scope: { kind: "loja", id: mine.partner } }, "loja", { mes: "2026-10" })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    }));
});

describe("day-1 notices", () => {
  const notice = (month: string, label: string) => ({ month, label, title: `Relatório de ${label} pronto`, body: "Baixe o PDF com os números do mês na tela de Estatísticas." });

  async function world(tx: Tx) {
    const [admin, owner, suspended, revoked] = users as [string, string, string, string];
    await createAccount(tx, admin);
    await createAccount(tx, owner);
    await createAccount(tx, suspended, "suspended");
    await createAccount(tx, revoked);
    const w = await counterWorld(tx);
    await assignRole(tx, admin, "school_admin", { schoolId: w.school });
    await assignRole(tx, owner, "partner_owner", { partnerId: w.partner });
    await assignRole(tx, suspended, "school_admin", { schoolId: w.school });
    await assignRole(tx, revoked, "school_admin", { schoolId: w.school });
    await tx`update app.role_assignments set status = 'revoked' where account_id = ${revoked}`;
    return { admin, owner, suspended, revoked };
  }

  const inbox = (tx: Tx, account: string) =>
    tx<{ title: string; deep_link: string }[]>`select title, deep_link from app.notifications where account_id = ${account} and kind = 'monthly_report' order by created_at`;
  const mails = (tx: Tx, account: string) =>
    tx<{ dedupe_key: string; payload: { kind: string; data: Record<string, string> } }[]>`
      select dedupe_key, payload from app.outbox where topic = 'email.notice' and payload->>'kind' = 'monthly_report' and dedupe_key like ${`%:${account}`}`;

  it("notifies each active school admin and store owner once, in the inbox and by e-mail, with no personal data", () =>
    withRollback(async (tx) => {
      const { admin, owner, suspended, revoked } = await world(tx);
      const first = await queueNoticesSql(executorFor(tx), notice("2026-10", "outubro de 2026"));
      expect(first).toBeGreaterThanOrEqual(2);
      expect(await inbox(tx, admin)).toEqual([{ title: "Relatório de outubro de 2026 pronto", deep_link: "/instituicao/estatisticas" }]);
      expect(await inbox(tx, owner)).toEqual([{ title: "Relatório de outubro de 2026 pronto", deep_link: "/parceiro/estatisticas" }]);
      expect(await inbox(tx, suspended)).toEqual([]);
      expect(await inbox(tx, revoked)).toEqual([]);
      const [mail] = await mails(tx, admin);
      expect(mail).toEqual({ dedupe_key: `monthly_report:2026-10:escola:${admin}`, payload: { kind: "monthly_report", to: expect.stringMatching(/@acc\.test$/), data: { month: "outubro de 2026", area: "escola" } } });
    }));

  it("a second run the same day sends nothing new; the next month sends again", () =>
    withRollback(async (tx) => {
      const { admin, owner } = await world(tx);
      await queueNoticesSql(executorFor(tx), notice("2026-10", "outubro de 2026"));
      const again = await queueNoticesSql(executorFor(tx), notice("2026-10", "outubro de 2026"));
      expect(again).toBe(0);
      expect(await inbox(tx, admin)).toHaveLength(1);
      expect(await mails(tx, owner)).toHaveLength(1);
      const next = await queueNoticesSql(executorFor(tx), notice("2026-11", "novembro de 2026"));
      expect(next).toBeGreaterThanOrEqual(2);
      expect(await inbox(tx, admin)).toHaveLength(2);
    }));

  it("writes an audit row with the month and the count only", () =>
    withRollback(async (tx) => {
      await world(tx);
      const count = await queueNoticesSql(executorFor(tx), notice("2026-10", "outubro de 2026"));
      const [row] = await tx`select action, after, actor_account_id from app.audit_logs where action = 'monthly_report.queued' order by seq desc limit 1`;
      expect(row).toMatchObject({ action: "monthly_report.queued", after: { month: "2026-10", accounts: count }, actor_account_id: null });
    }));
});
