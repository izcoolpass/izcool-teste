import { randomBytes } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BillingActor, PlanWrite } from "@/modules/billing";
import { createPlanSql, financeSql, planSql, plansSql, pricesSql, publicPricingSql, savePricesSql, updatePlanSql } from "@/modules/billing/infrastructure/billing-sql";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { CHECK_VIOLATION, FK_VIOLATION, PERMISSION_DENIED, asUser, attempt, expectPgError, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createSchool } from "../support/fixtures";

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(() => sql.end({ timeout: 2 }));

const dialect = new PgDialect();
const executorFor = (tx: Tx): SqlExecutor => ({
  async execute<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
    const compiled = dialect.sqlToQuery(query);
    return (await tx.unsafe(compiled.sql, compiled.params as never[])) as unknown as T[];
  },
});

/** The admin is the transaction jwt sub, as withSystemTransaction sets it (the audit author). */
async function superAdmin(tx: Tx): Promise<BillingActor> {
  const id = users[9]!;
  await createAccount(tx, id);
  await assignRole(tx, id, "super_admin");
  await tx`select set_config('request.jwt.claim.sub', ${id}, true)`;
  return { accountId: id, requestIp: null, isSuperAdmin: true };
}

const planId = () => `t_${randomBytes(3).toString("hex")}`;
const data = (extra: Partial<PlanWrite> = {}): PlanWrite => ({
  name: "Plano de teste", description: "Curta", monthlyPriceCents: 129000, maxMembers: 300, bullets: ["Um", "Dois"], isPublic: true, sortOrder: 99, ...extra,
});

describe("migration D132 defaults and constraints", () => {
  it("starts with one platform_prices row: site prices OFF, 2 free dependents, pack of 2, no pack price", () =>
    withRollback(async (tx) => {
      const rows = await tx`select * from app.platform_prices`;
      expect(rows.length).toBe(1);
      expect(await pricesSql(executorFor(tx))).toEqual({ showPublicPrices: false, dependentPackPriceCents: null, freeDependents: 2, packSize: 2 });
    }));

  it("keeps platform_prices one row, within D07 (free + pack <= 4) and with a non-negative price", () =>
    withRollback(async (tx) => {
      await expectPgError(attempt(tx, (s) => s`insert into app.platform_prices (id) values (false)`), CHECK_VIOLATION);
      await expectPgError(attempt(tx, (s) => s`update app.platform_prices set free_dependents = 3, pack_size = 2`), CHECK_VIOLATION);
      await expectPgError(attempt(tx, (s) => s`update app.platform_prices set dependent_pack_price = -1`), CHECK_VIOLATION);
      await expectPgError(attempt(tx, (s) => s`update app.platform_prices set pack_size = 0`), CHECK_VIOLATION);
    }));

  it("checks the features.bullets shape and the description length", () =>
    withRollback(async (tx) => {
      const id = planId();
      await tx`insert into app.plans (id, name, max_members, monthly_price) values (${id}, 'Teste', 10, 1)`;
      await expectPgError(attempt(tx, (s) => s`update app.plans set features = '{"bullets":"x"}'::jsonb where id = ${id}`), CHECK_VIOLATION);
      await expectPgError(attempt(tx, (s) => s`update app.plans set features = ${JSON.stringify({ bullets: Array(9).fill("x") })}::text::jsonb where id = ${id}`), CHECK_VIOLATION);
      await expectPgError(attempt(tx, (s) => s`update app.plans set description = ${"x".repeat(161)} where id = ${id}`), CHECK_VIOLATION);
      await tx`update app.plans set features = '{"bullets":["a"]}'::jsonb where id = ${id}`;
    }));

  it("cannot delete a plan a school uses (FK RESTRICT)", () =>
    withRollback(async (tx) => {
      await createSchool(tx);
      await expectPgError(attempt(tx, (s) => s`delete from app.plans where id = 'essencial'`), FK_VIOLATION);
    }));

  it("is server-only for sessions: no read or write of platform_prices, no write of plans", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      await expectPgError(asUser(tx, admin.accountId, (s) => s`select * from app.platform_prices`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, admin.accountId, (s) => s`update app.platform_prices set show_public_prices = true`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, admin.accountId, (s) => s`update app.plans set monthly_price = 1 where id = 'essencial'`), PERMISSION_DENIED);
      await expectPgError(asUser(tx, admin.accountId, (s) => s`insert into app.plans (id, name, max_members, monthly_price) values ('zz', 'Zz', 1, 1)`), PERMISSION_DENIED);
      // Sessions still read plans (school creation form).
      const rows = await asUser(tx, admin.accountId, (s) => s`select id from app.plans`);
      expect(rows.length).toBeGreaterThan(0);
    }));
});

describe("plan writes", () => {
  it("creates a plan with its bullets, audits it, and refuses a taken id", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const db = executorFor(tx);
      const id = planId();
      expect(await createPlanSql(db, admin, id, data())).toBe("created");
      expect(await createPlanSql(db, admin, id, data())).toBe("exists");
      expect(await planSql(db, id)).toMatchObject({ id, name: "Plano de teste", monthlyPriceCents: 129000, maxMembers: 300, bullets: ["Um", "Dois"], isPublic: true, schools: 0 });
      const [audit] = await tx<{ actor_account_id: string; after: { id: string; monthly_price: string; bullets: string[] } }[]>`
        select actor_account_id, after from app.audit_logs where action = 'plan.created' order by seq desc limit 1`;
      expect(audit?.actor_account_id).toBe(admin.accountId);
      expect(audit?.after).toMatchObject({ id, monthly_price: "1290.00", bullets: ["Um", "Dois"] });
    }));

  it("updates with before/after in the audit, keeps other features keys and never touches schools.member_limit", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const db = executorFor(tx);
      const id = planId();
      await createPlanSql(db, admin, id, data());
      await tx`update app.plans set features = features || '{"extra":1}'::jsonb where id = ${id}`;
      const school = await createSchool(tx, { limit: 123 });
      await tx`update app.schools set plan_id = ${id} where id = ${school}`;

      expect(await updatePlanSql(db, admin, id, data({ monthlyPriceCents: 150000, maxMembers: 900, bullets: ["Novo"], isPublic: false }))).toBe("updated");
      expect(await planSql(db, id)).toMatchObject({ monthlyPriceCents: 150000, maxMembers: 900, bullets: ["Novo"], isPublic: false, schools: 1 });
      const [features] = await tx<{ features: { extra?: number } }[]>`select features from app.plans where id = ${id}`;
      expect(features?.features.extra).toBe(1);
      const [s] = await tx<{ member_limit: number }[]>`select member_limit from app.schools where id = ${school}`;
      expect(s?.member_limit).toBe(123);

      const [audit] = await tx<{ before: { monthly_price: string; max_members: number }; after: { monthly_price: string; max_members: number } }[]>`
        select before, after from app.audit_logs where action = 'plan.updated' order by seq desc limit 1`;
      expect(audit?.before).toMatchObject({ monthly_price: "1290.00", max_members: 300 });
      expect(audit?.after).toMatchObject({ monthly_price: "1500.00", max_members: 900 });
      expect(await updatePlanSql(db, admin, "nao_existe", data())).toBe("not_found");
    }));

  it("refuses an actor that is not an active super admin, before writing anything", () =>
    withRollback(async (tx) => {
      const id = users[8]!;
      await createAccount(tx, id);
      await assignRole(tx, id, "school_admin", { schoolId: await createSchool(tx) });
      const actor: BillingActor = { accountId: id, requestIp: null, isSuperAdmin: true };
      const db = executorFor(tx);
      expect(await createPlanSql(db, actor, planId(), data())).toBe("forbidden");
      expect(await updatePlanSql(db, actor, "essencial", data())).toBe("forbidden");
      expect(await savePricesSql(db, actor, { showPublicPrices: true, dependentPackPriceCents: 100, freeDependents: 2, packSize: 2 })).toBe("forbidden");
      expect((await tx`select 1 from app.audit_logs where action in ('plan.created', 'plan.updated', 'platform_prices.updated')`).length).toBe(0);
    }));
});

describe("platform prices and the public read", () => {
  it("saves the values with a before/after audit", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const db = executorFor(tx);
      expect(await savePricesSql(db, admin, { showPublicPrices: true, dependentPackPriceCents: 4990, freeDependents: 1, packSize: 3 })).toBe("saved");
      expect(await pricesSql(db)).toEqual({ showPublicPrices: true, dependentPackPriceCents: 4990, freeDependents: 1, packSize: 3 });
      const [audit] = await tx<{ before: { show_public_prices: boolean }; after: { dependent_pack_price: string; pack_size: number } }[]>`
        select before, after from app.audit_logs where action = 'platform_prices.updated' order by seq desc limit 1`;
      expect(audit?.before.show_public_prices).toBe(false);
      expect(audit?.after).toMatchObject({ dependent_pack_price: "49.90", pack_size: 3 });
    }));

  it("shows nothing publicly while the switch is OFF, even for public plans", () =>
    withRollback(async (tx) => {
      expect(await publicPricingSql(executorFor(tx))).toEqual({ show: false, plans: [], dependentPack: null });
    }));

  it("with the switch ON shows only public plans, in order, with the public fields", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const db = executorFor(tx);
      const shown = planId();
      const hidden = planId();
      await createPlanSql(db, admin, shown, data({ name: "Visível", sortOrder: 0 }));
      await createPlanSql(db, admin, hidden, data({ name: "Oculto", isPublic: false }));
      await savePricesSql(db, admin, { showPublicPrices: true, dependentPackPriceCents: 4990, freeDependents: 2, packSize: 2 });
      const result = await publicPricingSql(db);
      expect(result.show).toBe(true);
      expect(result.plans[0]).toEqual({ id: shown, name: "Visível", description: "Curta", monthlyPriceCents: 129000, maxMembers: 300, bullets: ["Um", "Dois"] });
      expect(result.plans.some((p) => p.id === hidden)).toBe(false);
      expect(result.dependentPack).toEqual({ freeDependents: 2, packSize: 2, priceCents: 4990 });
    }));
});

describe("finance summary", () => {
  it("counts schools, active schools and active members per plan in one query, and lists plans without schools", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const db = executorFor(tx);
      const id = planId();
      await createPlanSql(db, admin, id, data({ monthlyPriceCents: 10000 }));
      const [a, b, c] = [await createSchool(tx), await createSchool(tx), await createSchool(tx)];
      await tx`update app.schools set plan_id = ${id} where id in (${a!}, ${b!}, ${c!})`;
      await tx`update app.schools set status = 'trial' where id = ${c!}`;
      await createMember(tx, a!);
      await createMember(tx, a!);
      await createMember(tx, b!, { status: "suspended" });
      await createMember(tx, c!);

      const rows = await financeSql(db);
      expect(rows.find((r) => r.planId === id)).toEqual({ planId: id, name: "Plano de teste", priceCents: 10000, schools: 3, activeSchools: 2, activeMembers: 3 });
      expect(rows.length).toBe((await plansSql(db)).length);
    }));
});
