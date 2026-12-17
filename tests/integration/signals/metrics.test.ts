import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordVisitSql } from "@/modules/identity/infrastructure/privileged-visit";
import { metricsOverviewSql, saveVisibilitySql, visibilitySql } from "@/modules/statistics/infrastructure/metrics/admin-sql";
import { collectMetricsSql } from "@/modules/statistics/infrastructure/metrics/collect-sql";
import { countMetricsSql } from "@/shared/infrastructure/metrics-sql";
import { testUserIds } from "../support/auth-users";
import { card, confirmUse, counterWorld, executorFor, offer, redemptionIdOf, type CounterWorld } from "../support/counter";
import { asUser, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, hex64 } from "../support/fixtures";

/** D174 — daily metrics through the real SQL. Every test rolls back. */
let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

const CHECK_VIOLATION = "23514";
const total = async (tx: Tx, w: Pick<CounterWorld, "school">, metric: string, dimension = "", detail = "") =>
  Number((await tx`select coalesce(sum(value), 0)::int as n from app.metric_daily where metric = ${metric} and school_id = ${w.school} and dimension = ${dimension} and detail = ${detail}`)[0]!.n);
/** A use registered `days` ago. */
async function useAt(tx: Tx, w: CounterWorld, benefit: string, days: number): Promise<string> {
  const member = await card(tx, w.school);
  const id = redemptionIdOf(await confirmUse(tx, w, member.id, benefit));
  await tx`update app.redemptions set created_at = now() - make_interval(days => ${days}) where id = ${id}`;
  return id;
}

describe("nightly collection", () => {
  it("fills the history once, adds nothing on a second run, and keeps tenants apart", () =>
    withRollback(async (tx) => {
      const a = await counterWorld(tx);
      const b = await counterWorld(tx);
      const benefit = await offer(tx, a);
      await useAt(tx, a, benefit, 1);
      await useAt(tx, a, benefit, 200);
      await useAt(tx, a, benefit, 0);
      await tx`delete from app.metric_daily`;
      await tx`delete from app.metric_days`;
      const first = await collectMetricsSql(executorFor(tx));
      expect(first.stocks).toBeGreaterThan(0);
      // Yesterday's and the old one; today is not over yet.
      expect(await total(tx, a, "uso.registros")).toBe(2);
      expect(await total(tx, a, "uso.registros", "tipo", "student")).toBe(2);
      expect(await total(tx, a, "uso.economia")).toBe(2000);
      expect(await total(tx, a, "carteirinhas.ativas")).toBe(3);
      expect(await total(tx, b, "uso.registros")).toBe(0);
      const rows = await tx`select * from app.metric_daily order by metric, day, school_id, partner_id, benefit_id, dimension, detail`;
      expect((await collectMetricsSql(executorFor(tx))).stocks).toBe(0);
      expect(await tx`select * from app.metric_daily order by metric, day, school_id, partner_id, benefit_id, dimension, detail`).toEqual(rows);
    }), 60_000);

  it("a use cancelled after it was counted leaves the total and enters the cancellations", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const id = await useAt(tx, w, await offer(tx, w), 1);
      await collectMetricsSql(executorFor(tx));
      const before = await total(tx, w, "uso.registros");
      await tx`update app.redemptions set status = 'cancelled', cancelled_at = now() - interval '1 day', cancelled_by = ${w.ana.id}, cancel_reason = 'teste' where id = ${id}`;
      await collectMetricsSql(executorFor(tx));
      expect([before, await total(tx, w, "uso.registros"), await total(tx, w, "uso.cancelados", "quem", "atendente")]).toEqual([1, 0, 1]);
    }), 60_000);
});

describe("numbers that must survive what happens later", () => {
  it("a week without collecting is filled in by the next run", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const benefit = await offer(tx, w);
      await useAt(tx, w, benefit, 30);
      await useAt(tx, w, benefit, 8);
      await tx`delete from app.metric_daily`;
      await tx`delete from app.metric_days`;
      await collectMetricsSql(executorFor(tx));
      // As if the job had last worked 10 days ago.
      await tx`delete from app.metric_daily where day > current_date - 10`;
      await tx`delete from app.metric_days`;
      await tx`insert into app.metric_days (day) values (current_date - 10)`;
      await collectMetricsSql(executorFor(tx));
      expect(await total(tx, w, "uso.registros")).toBe(2);
    }), 60_000);

  it("an offer edited after its approval, and a dependent removed later, keep their decisions", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const benefit = await offer(tx, w);
      const dependent = await card(tx, w.school, { kind: "dependent" });
      const log = (action: string, entity: string, id: string, hoursAgo: number, after: string) => tx`
        insert into app.audit_logs (created_at, seq, school_id, action, entity, entity_id, after, prev_hash, row_hash)
        values (now() - interval '2 days' - make_interval(hours => ${hoursAgo}), (select coalesce(max(seq), 0) + 1 from app.audit_logs), ${w.school}, ${action}, ${entity}, ${id}, ${after}::text::jsonb, ${hex64()}, ${hex64()})`;
      await log("benefit.create", "benefit", benefit, 90, "{}");
      await log("benefit.update", "benefit", benefit, 3, "{}");
      await log("benefit.review", "benefit", benefit, 2, '{"approval":"approved"}');
      await log("dependent.requested", "dependent", dependent.id, 5, "{}");
      await log("dependent.approved", "dependent", dependent.id, 1, "{}");
      await tx`delete from app.metric_daily`;
      await collectMetricsSql(executorFor(tx));
      // The offer waited one hour since its last edit, not since it was created.
      expect([await total(tx, w, "ofertas.decididas", "resultado", "approved"), await total(tx, w, "ofertas.tempo_decidir")]).toEqual([1, 3600]);
      expect([await total(tx, w, "dependentes.decididos", "resultado", "approved"), await total(tx, w, "dependentes.tempo_decidir")]).toEqual([1, 14_400]);
    }), 60_000);
});

describe("live counter", () => {
  it("adds up, counts one subject once a day, and finds the school and the store of an offer", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const benefitId = await offer(tx, w);
      const db = executorFor(tx);
      const once = hex64();
      const hit = { metric: "balcao.recusas" as const, benefitId, details: { motivo: "esgotado" } };
      await countMetricsSql(db, [{ ...hit, once }, { ...hit, once }]);
      await countMetricsSql(db, [{ ...hit, once }]);
      await countMetricsSql(db, [hit, hit]);
      expect(await total(tx, w, "balcao.recusas")).toBe(3);
      expect(await total(tx, w, "balcao.recusas", "motivo", "esgotado")).toBe(3);
      expect((await tx`select distinct partner_id from app.metric_daily where school_id = ${w.school}`).map((r) => r.partner_id)).toEqual([w.partner]);
    }));

  it("a person is one visit a day, and the visit marks the account", () =>
    withRollback(async (tx) => {
      const w = await counterWorld(tx);
      const account = await createAccount(tx, users[0]!);
      const visit = () => recordVisitSql(executorFor(tx), account, { schoolId: w.school }, true);
      expect([await visit(), await visit()]).toEqual([true, false]);
      expect(await total(tx, w, "acesso.pessoas", "aparelho", "celular")).toBe(1);
      expect((await tx`select last_seen_at from app.accounts where id = ${account}`)[0]!.last_seen_at).not.toBeNull();
    }));

  it("the database refuses typed text as a detail", () =>
    withRollback(async (tx) => {
      for (const detail of ["Maria Silva", "maria@escola.com"]) {
        await expectPgError(tx.savepoint((sp) => sp`insert into app.metric_daily (day, metric, dimension, detail, value) values (current_date, 'busca.pessoas', 'texto', ${detail}, 1)`), CHECK_VIOLATION);
      }
    }));
});

describe("access", () => {
  it("no session reads or writes the three tables", () =>
    withRollback(async (tx) => {
      for (const table of ["metric_daily", "metric_days", "metric_visibility"]) {
        await expectPgError(asUser(tx, users[0]!, (sp) => sp`select * from app.${sp(table)}`), PERMISSION_DENIED);
      }
    }));

  it("only a super admin saves what a role sees, and it is audited", () =>
    withRollback(async (tx) => {
      const account = await createAccount(tx, users[0]!);
      const db = executorFor(tx);
      const row = { role: "school_staff" as const, metric: "uso.registros", dimension: "", visible: true };
      expect(await saveVisibilitySql(db, account, "school_staff", [row])).toBe("forbidden");
      await assignRole(tx, account, "super_admin");
      expect(await saveVisibilitySql(db, account, "school_staff", [row])).toBe("saved");
      expect((await visibilitySql(db)).filter((r) => r.role === "school_staff")).toEqual([row]);
      expect(await saveVisibilitySql(db, account, "school_staff", [])).toBe("saved");
      expect((await visibilitySql(db)).filter((r) => r.role === "school_staff")).toEqual([]);
      expect(Number((await tx`select count(*)::int as n from app.audit_logs where action = 'metric_visibility.updated' and created_at >= now()`)[0]!.n)).toBe(2);
      expect((await metricsOverviewSql(db)).totals).toBeTypeOf("object");
    }));
});
