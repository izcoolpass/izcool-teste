import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, describe, expect, it } from "vitest";
import { listSchoolsQuery, NO_NETWORK } from "@/modules/tenancy/domain/school";
import { schoolRowsSql } from "@/modules/tenancy/infrastructure/admin-queries";
import { closeDatabase } from "@/shared/infrastructure/db/connection";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createNetwork, createSchool } from "../support/fixtures";

/** D168: filters and sort of /admin/instituicoes, as the super admin. Other institutions may exist in the database. */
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

describe("institutions list of the super admin", () => {
  it("filters by network, kind and prefix, and sorts by members", async () => {
    const [admin] = await testUserIds();
    await withRollback(async (tx) => {
      await createAccount(tx, admin!);
      await assignRole(tx, admin!, "super_admin");
      const network = await createNetwork(tx);
      const small = await createSchool(tx, { networkId: network });
      const large = await createSchool(tx, { networkId: network });
      const alone = await createSchool(tx);
      await tx`update app.schools set kind = 'company' where id = ${small}`;
      await createMember(tx, small);
      for (let i = 0; i < 2; i++) await createMember(tx, large);
      const list = async (q: Record<string, string>) => (await asUser(tx, admin!, (sp) => Promise.resolve(schoolRowsSql(executorFor(sp), listSchoolsQuery.parse(q))))).map((r) => r.id);

      expect(await list({ rede: network, ordem: "membros" })).toEqual([large, small]);
      expect(await list({ rede: network, ordem: "membros", sentido: "asc" })).toEqual([small, large]);
      expect(await list({ rede: network, tipo: "company" })).toEqual([small]);
      const [row] = await tx<{ prefix: string }[]>`select member_code_prefix as prefix from app.schools where id = ${alone}`;
      const q = row!.prefix.toLowerCase();
      expect(await list({ q })).toContain(alone);
      expect(await list({ q, rede: NO_NETWORK })).toContain(alone);
      expect(await list({ q, rede: network })).not.toContain(alone);
    });
  });
});
