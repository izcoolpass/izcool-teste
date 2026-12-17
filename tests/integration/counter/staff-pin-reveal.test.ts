import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createStaffSql, revealStaffPinSql, setStaffPinSql } from "@/modules/partners/infrastructure/partner-sql";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createPartner, createSchool } from "../support/fixtures";

/** D169: who can read an attendant's sealed PIN, and what is recorded. Every test rolls back. */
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
const hex = (c: string) => c.repeat(64);

async function world(tx: Tx) {
  const [owner, other, admin, coordinator] = users as [string, string, string, string];
  for (const u of [owner, other, admin, coordinator]) await createAccount(tx, u);
  const [store, otherStore] = [await createPartner(tx), await createPartner(tx)];
  await assignRole(tx, owner, "partner_owner", { partnerId: store });
  await assignRole(tx, other, "partner_owner", { partnerId: otherStore });
  await assignRole(tx, admin, "super_admin");
  await assignRole(tx, coordinator, "school_admin", { schoolId: await createSchool(tx) });
  const made = await asUser(tx, owner, (sp) => createStaffSql(executorFor(sp), store, { displayName: "Ana Caixa", locationId: null, pinDigest: hex("a"), pinSealed: "v1:sealed-a" }));
  if (made === "location_not_found") throw new Error("staff not created");
  const reveal = (account: string, partner = store) => asUser(tx, account, (sp) => revealStaffPinSql(executorFor(sp), partner, made.id));
  const views = () => tx<{ actor_account_id: string; after: unknown }[]>`select actor_account_id, after from app.audit_logs where action = 'partner.staff_pin_reveal' and entity_id = ${made.id}`;
  return { owner, other, admin, coordinator, store, otherStore, staff: made.id, reveal, views };
}

describe("app.reveal_staff_pin (D169)", () => {
  it("gives the owner the sealed PIN and records who saw whose, without the PIN", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await w.reveal(w.owner)).toEqual({ sealed: "v1:sealed-a" });
      expect([...(await w.views())]).toEqual([{ actor_account_id: w.owner, after: { display_name: "Ana Caixa" } }]);
    }));

  it("gives nothing to another store, the institution or the super admin, and records nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      for (const account of [w.other, w.admin, w.coordinator]) expect(await w.reveal(account)).toBe("not_found");
      expect(await w.reveal(w.other, w.otherStore)).toBe("not_found");
      expect(await w.views()).toHaveLength(0);
      await expectPgError(asUser(tx, w.owner, (s) => s`select pin_ciphertext from app.partner_staff`), PERMISSION_DENIED);
    }));

  it("follows a changed PIN, and is dropped when a writer changes only the digest", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      await asUser(tx, w.owner, (sp) => setStaffPinSql(executorFor(sp), w.store, w.staff, { pinDigest: hex("b"), pinSealed: "v1:sealed-b" }));
      expect(await w.reveal(w.owner)).toEqual({ sealed: "v1:sealed-b" });
      await tx`update app.partner_staff set pin_digest = ${hex("c")} where id = ${w.staff}`;
      expect(await w.reveal(w.owner)).toEqual({ sealed: null });
      expect(await w.views()).toHaveLength(1);
    }));
});
