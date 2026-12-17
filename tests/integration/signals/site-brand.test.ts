import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BrandActor } from "@/modules/brand";
import { clearIconSql, listIconsSql, setIconSql } from "@/modules/brand/infrastructure/brand-sql";
import type { SiteActor } from "@/modules/site";
import { readSiteSql, saveContentSql, setImageSql } from "@/modules/site/infrastructure/site-sql";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { CHECK_VIOLATION, PERMISSION_DENIED, asUser, attempt, expectPgError, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount } from "../support/fixtures";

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
async function superAdmin(tx: Tx): Promise<SiteActor & BrandActor> {
  const id = users[9]!;
  await createAccount(tx, id);
  await assignRole(tx, id, "super_admin");
  await tx`select set_config('request.jwt.claim.sub', ${id}, true)`;
  return { accountId: id, requestIp: null, isSuperAdmin: true };
}

async function nobody(tx: Tx): Promise<SiteActor & BrandActor> {
  const id = users[8]!;
  await createAccount(tx, id);
  await tx`select set_config('request.jwt.claim.sub', ${id}, true)`;
  return { accountId: id, requestIp: null, isSuperAdmin: false };
}

const UPLOAD_A = "brand/app/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UPLOAD_B = "brand/app/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const HERO = { file: "hero-home-cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp", alt: "Alunos na porta" };

const auditsOf = (tx: Tx, action: string) =>
  tx<{ actor_account_id: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }[]>`
    select actor_account_id, before, after from app.audit_logs where action = ${action} order by seq desc`;

describe("site_settings and brand_icons are server-only", () => {
  it("sessions can neither read nor write them, and the site document is a single row", () =>
    withRollback(async (tx) => {
      const [account] = users as [string];
      await createAccount(tx, account);
      for (const table of ["site_settings", "brand_icons"]) {
        await expectPgError(attempt(tx, (sp) => asUser(sp, account, (s) => s.unsafe(`select * from app.${table}`))), PERMISSION_DENIED);
        await expectPgError(attempt(tx, (sp) => asUser(sp, account, (s) => s.unsafe(`delete from app.${table}`))), PERMISSION_DENIED);
      }
      await expectPgError(attempt(tx, (sp) => sp`insert into app.site_settings (id) values (2)`), CHECK_VIOLATION);
      const [row] = await tx<{ n: number }[]>`select count(*)::int as n from app.site_settings`;
      expect(row?.n).toBe(1);
    }));

  it("the site-assets bucket is private", async () => {
    const [bucket] = await sql<{ public: boolean }[]>`select public from storage.buckets where id = 'site-assets'`;
    expect(bucket?.public).toBe(false);
  });
});

describe("saving the site text (D130)", () => {
  it("merges the patch, bumps the revision once and audits only the changed keys", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const ex = executorFor(tx);
      const start = await readSiteSql(ex);
      const out = await saveContentSql(ex, admin, start.revision, { "home.eyebrow": "novo selo", "footer.tagline": "nova frase" });
      expect(out).toEqual({ kind: "ok", revision: start.revision + 1, changed: 2 });
      const after = await readSiteSql(ex);
      expect(after.content).toMatchObject({ "home.eyebrow": "novo selo", "footer.tagline": "nova frase" });
      expect(after.revision).toBe(start.revision + 1);
      const [audit] = await auditsOf(tx, "site.content_updated");
      expect(audit?.actor_account_id).toBe(admin.accountId);
      expect(audit?.after).toEqual({ "home.eyebrow": "novo selo", "footer.tagline": "nova frase" });
      // null drops an override; the other keys stay.
      await saveContentSql(ex, admin, after.revision, { "home.eyebrow": null });
      const dropped = await readSiteSql(ex);
      expect(dropped.content["home.eyebrow"]).toBeUndefined();
      expect(dropped.content["footer.tagline"]).toBe("nova frase");
    }));

  it("refuses a stale revision and changes nothing", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const ex = executorFor(tx);
      const start = await readSiteSql(ex);
      await saveContentSql(ex, admin, start.revision, { "home.eyebrow": "primeira pessoa" });
      expect(await saveContentSql(ex, admin, start.revision, { "home.eyebrow": "segunda pessoa" })).toEqual({ kind: "stale" });
      expect((await readSiteSql(ex)).content["home.eyebrow"]).toBe("primeira pessoa");
    }));

  it("a save that changes nothing neither bumps the revision nor writes an audit row", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const ex = executorFor(tx);
      const start = await readSiteSql(ex);
      const before = (await auditsOf(tx, "site.content_updated")).length;
      expect(await saveContentSql(ex, admin, start.revision, { "home.eyebrow": null })).toEqual({ kind: "ok", revision: start.revision, changed: 0 });
      expect((await auditsOf(tx, "site.content_updated")).length).toBe(before);
    }));

  it("only a super admin writes, even when the use case check is skipped", () =>
    withRollback(async (tx) => {
      const other = await nobody(tx);
      const ex = executorFor(tx);
      const start = await readSiteSql(ex);
      expect(await saveContentSql(ex, other, start.revision, { "home.eyebrow": "x" })).toEqual({ kind: "forbidden" });
      expect(await setImageSql(ex, other, "home", HERO)).toEqual({ kind: "forbidden" });
      expect((await readSiteSql(ex)).revision).toBe(start.revision);
    }));

  it("the table refuses a document that is not an object", () =>
    withRollback(async (tx) => {
      await expectPgError(attempt(tx, (sp) => sp`update app.site_settings set content = '[]'::jsonb`), CHECK_VIOLATION);
      await expectPgError(attempt(tx, (sp) => sp`update app.site_settings set revision = -1`), CHECK_VIOLATION);
    }));
});

describe("site images (D130)", () => {
  it("sets and clears a reference without bumping the revision, auditing before and after", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const ex = executorFor(tx);
      const start = await readSiteSql(ex);
      const set = await setImageSql(ex, admin, "home", HERO);
      expect(set).toMatchObject({ kind: "ok" });
      const mid = await readSiteSql(ex);
      expect(mid.images.home).toEqual(HERO);
      expect(mid.revision).toBe(start.revision);
      const [setAudit] = await auditsOf(tx, "site.image_set");
      expect(setAudit?.after).toEqual({ key: "home", image: HERO });

      expect(await setImageSql(ex, admin, "home", null)).toEqual({ kind: "ok", previous: HERO });
      expect((await readSiteSql(ex)).images.home).toBeUndefined();
      const [removeAudit] = await auditsOf(tx, "site.image_removed");
      expect(removeAudit?.before).toEqual({ key: "home", image: HERO });
    }));
});

describe("brand icons (D131)", () => {
  it("upserts one row per slot, returns the previous prefix and audits each change", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const ex = executorFor(tx);
      await tx`delete from app.brand_icons where slot = 'app'`;
      expect(await setIconSql(ex, admin, "app", UPLOAD_A)).toEqual({ kind: "ok", previous: null });
      expect(await setIconSql(ex, admin, "app", UPLOAD_B)).toEqual({ kind: "ok", previous: UPLOAD_A });
      const rows = (await listIconsSql(ex)).filter((r) => r.slot === "app");
      expect(rows).toHaveLength(1);
      expect(rows[0]?.filePrefix).toBe(UPLOAD_B);
      const audits = await auditsOf(tx, "brand.icon_set");
      expect(audits[0]).toMatchObject({ actor_account_id: admin.accountId, before: { slot: "app", file_prefix: UPLOAD_A }, after: { slot: "app", file_prefix: UPLOAD_B } });
    }));

  it("resets a slot (row gone, audit written) and says NOT_FOUND when there is nothing to reset", () =>
    withRollback(async (tx) => {
      const admin = await superAdmin(tx);
      const ex = executorFor(tx);
      await tx`delete from app.brand_icons where slot = 'test'`;
      expect(await clearIconSql(ex, admin, "test")).toEqual({ kind: "not_found" });
      await setIconSql(ex, admin, "test", "brand/test/dddddddd-dddd-4ddd-8ddd-dddddddddddd");
      expect(await clearIconSql(ex, admin, "test")).toEqual({ kind: "ok", previous: "brand/test/dddddddd-dddd-4ddd-8ddd-dddddddddddd" });
      expect((await listIconsSql(ex)).some((r) => r.slot === "test")).toBe(false);
      expect((await auditsOf(tx, "brand.icon_reset")).length).toBeGreaterThan(0);
    }));

  it("only a super admin writes, and the table refuses an unknown slot or a prefix outside the slot folders", () =>
    withRollback(async (tx) => {
      const other = await nobody(tx);
      const ex = executorFor(tx);
      expect(await setIconSql(ex, other, "app", UPLOAD_A)).toEqual({ kind: "forbidden" });
      expect(await clearIconSql(ex, other, "app")).toEqual({ kind: "forbidden" });
      await expectPgError(attempt(tx, (sp) => sp`insert into app.brand_icons (slot, file_prefix) values ('other', ${UPLOAD_A})`), CHECK_VIOLATION);
      await expectPgError(attempt(tx, (sp) => sp`insert into app.brand_icons (slot, file_prefix) values ('admin', '../../etc')`), CHECK_VIOLATION);
    }));
});
