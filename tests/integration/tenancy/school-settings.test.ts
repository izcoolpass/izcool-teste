import { randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { logoFiles } from "@/modules/tenancy/infrastructure/privileged-logo-files";
import { isCurrentLogoSql, setLogoSql, updateSettingsSql } from "@/modules/tenancy/infrastructure/settings-sql";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import { testUserIds } from "../support/auth-users";
import { asUser, attempt, expectPgError, PERMISSION_DENIED, sql, withRollback, type Tx } from "../support/db";
import { assignRole, createAccount, createMember, createSchool } from "../support/fixtures";

let users: string[] = [];
beforeAll(async () => {
  users = await testUserIds();
});
afterAll(async () => {
  await sql.end({ timeout: 2 });
});

const dialect = new PgDialect();
const executorFor = (tx: Tx): SqlExecutor => ({
  async execute<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
    const compiled = dialect.sqlToQuery(query);
    return (await tx.unsafe(compiled.sql, compiled.params as never[])) as unknown as T[];
  },
});

const INPUT = { brandColor: "#0B3D91", valueCaptureMode: "real" as const, whatsapp: "+5515998765432", weeklyPushCap: 3 };

async function world(tx: Tx) {
  const [coordinator, office, otherCoordinator, member, outsider] = users as [string, string, string, string, string];
  const school = await createSchool(tx);
  const other = await createSchool(tx);
  for (const id of [coordinator, office, otherCoordinator, member, outsider]) await createAccount(tx, id);
  await assignRole(tx, coordinator, "school_admin", { schoolId: school });
  await assignRole(tx, office, "school_staff", { schoolId: school });
  await assignRole(tx, otherCoordinator, "school_admin", { schoolId: other });
  await createMember(tx, school, { accountId: member });
  await createMember(tx, other, { accountId: outsider });
  return { coordinator, office, otherCoordinator, member, outsider, school, other };
}

const settingsOf = (tx: Tx, school: string) =>
  tx`select brand_color, value_capture_mode::text as mode, whatsapp_number, logo_path, weekly_push_cap::int as cap from app.school_settings where school_id = ${school}`.then((r) => r[0]);

describe("school configuration (D91)", () => {
  it("the coordination saves color, mode and WhatsApp, audited with before and after", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await asUser(tx, w.coordinator, (sp) => updateSettingsSql(executorFor(sp), w.school, INPUT))).toBe("ok");
      expect(await settingsOf(tx, w.school)).toMatchObject({ brand_color: "#0B3D91", mode: "real", whatsapp_number: "+5515998765432", cap: 3 });
      const [log] = await tx`select actor_account_id, before, after from app.audit_logs where action = 'school.settings' and entity_id = ${w.school}`;
      expect(log).toMatchObject({ actor_account_id: w.coordinator, before: { brand_color: "#C8102E", value_capture_mode: "estimated" }, after: { brand_color: "#0B3D91", whatsapp: "+5515998765432", weekly_push_cap: 3 } });
    }));

  it("the office and another school's coordination change nothing", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      expect(await asUser(tx, w.office, (sp) => updateSettingsSql(executorFor(sp), w.school, INPUT))).toBe("not_found");
      expect(await asUser(tx, w.otherCoordinator, (sp) => updateSettingsSql(executorFor(sp), w.school, INPUT))).toBe("not_found");
      expect(await settingsOf(tx, w.school)).toMatchObject({ brand_color: "#C8102E", mode: "estimated" });
      // Commercial settings stay with the platform, even for the coordination.
      await expectPgError(asUser(tx, w.coordinator, (sp) => sp`update app.school_settings set monthly_promo_cap = 99 where school_id = ${w.school}`), PERMISSION_DENIED);
    }));

  it("a logo must live in the school's own folder; replacing returns the previous file", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const first = `${w.school}/${randomUUID()}.webp`;
      const second = `${w.school}/${randomUUID()}.webp`;
      expect(await asUser(tx, w.coordinator, (sp) => setLogoSql(executorFor(sp), w.school, first))).toEqual({ previous: null });
      expect(await asUser(tx, w.coordinator, (sp) => setLogoSql(executorFor(sp), w.school, second))).toEqual({ previous: first });
      expect(await asUser(tx, w.coordinator, (sp) => setLogoSql(executorFor(sp), w.school, null))).toEqual({ previous: second });
      const audits = await tx`select after from app.audit_logs where action = 'school.logo' and entity_id = ${w.school} order by seq`;
      expect(audits.map((a) => (a.after as { logo_path: string | null }).logo_path)).toEqual([first, second, null]);
      await expectPgError(attempt(tx, (sp) => asUser(sp, w.coordinator, (s2) => setLogoSql(executorFor(s2), w.school, `${w.other}/${randomUUID()}.webp`))), PERMISSION_DENIED, /school folder/);
    }));

  it("the logo route answers only for the current logo of a school the viewer may read", () =>
    withRollback(async (tx) => {
      const w = await world(tx);
      const path = `${w.school}/${randomUUID()}.webp`;
      await asUser(tx, w.coordinator, (sp) => setLogoSql(executorFor(sp), w.school, path));
      const current = (who: string, p = path) => asUser(tx, who, (sp) => isCurrentLogoSql(executorFor(sp), w.school, p));
      expect(await current(w.member)).toBe(true);
      expect(await current(w.office)).toBe(true);
      expect(await current(w.outsider)).toBe(false);
      expect(await current(w.otherCoordinator)).toBe(false);
      expect(await current(w.member, `${w.school}/${randomUUID()}.webp`)).toBe(false);
    }));
});

describe("logo files in Storage (D91)", () => {
  it("writes, reads and deletes in the private bucket", async () => {
    const path = `${randomUUID()}/${randomUUID()}.webp`;
    const webp = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).webp().toBuffer());
    try {
      await logoFiles.put(path, webp);
      expect(await logoFiles.read(path)).toEqual(webp);
    } finally {
      await logoFiles.remove([path]);
    }
    expect(await logoFiles.read(path)).toBeNull();
  });
});
