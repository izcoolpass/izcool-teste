import { getTableColumns, getTableName, is } from "drizzle-orm";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@db/schema";
import { sql } from "../support/db";

afterAll(() => sql.end({ timeout: 2 }));

/** The ONLY functions a session may call (mirror of the latest lock_down_functions allowlist, 0025_db_defense.sql). */
const SESSION_FUNCTIONS = [
  "app.administered_network_ids", "app.administered_school_ids", "app.answer_nps", "app.remove_push_subscription", "app.save_push_subscription", "app.canonical_email", "app.catalog_partnership_ids", "app.current_account_is_active", "app.has_role",
  "app.is_super_admin", "app.is_valid_cpf", "app.issue_activation_codes", "app.managed_school_ids", "app.mark_notifications_read", "app.member_edit_history", "app.member_guardians", "app.member_school_ids",
  "app.my_guarded_member_ids", "app.my_household_member_ids", "app.my_member_ids", "app.my_session_context", "app.network_partner_usage", "app.network_school_staff", "app.network_unit_counts", "app.owned_partner_ids", "app.readable_school_ids",
  "app.platform_notice_audience", "app.school_notice_audience", "app.send_platform_notice", "app.send_school_notice", "app.set_partner_offline_counter", "app.set_partner_status", "app.set_platform_push_settings", "app.set_school_push_cap", "app.visible_partner_ids", "app.write_audit",
  "app.reveal_staff_pin", "app.impersonation_check", "app.impersonation_end", "app.impersonation_start",
].sort();

describe("database privileges (default deny)", () => {
  it("every app table has RLS enabled", async () => {
    const rows = await sql`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'app' and c.relkind in ('r','p') and not c.relispartition and not c.relrowsecurity`;
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it("anon has no table privilege and no schema usage", async () => {
    const grants = await sql`select table_name from information_schema.role_table_grants where table_schema in ('app','app_private') and grantee in ('anon','PUBLIC')`;
    expect(grants).toHaveLength(0);
    const [usage] = await sql`select has_schema_privilege('anon','app','usage') as app, has_schema_privilege('authenticated','app_private','usage') as priv`;
    expect(usage).toEqual({ app: false, priv: false });
  });

  it("sessions can execute exactly the allow-listed functions", async () => {
    const rows = await sql<{ fn: string; anon: boolean; authd: boolean }[]>`
      select n.nspname || '.' || p.proname as fn, has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as authd
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('app','app_private') and p.prokind = 'f'`;
    expect(rows.filter((r) => r.anon).map((r) => r.fn)).toEqual([]);
    expect(rows.filter((r) => r.authd).map((r) => r.fn).sort()).toEqual(SESSION_FUNCTIONS);
  });

  it("every SECURITY DEFINER function pins search_path", async () => {
    const rows = await sql`select n.nspname || '.' || p.proname as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('app','app_private') and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`;
    expect(rows).toHaveLength(0);
  });

  it("the Data API does not expose the app schema", async () => {
    const [row] = await sql`select coalesce(current_setting('pgrst.db_schemas', true), '') as schemas`;
    expect(String(row?.schemas)).not.toMatch(/\bapp\b/);
  });
});

describe("Drizzle mirror matches the database (schema drift)", () => {
  const tables = Object.values(schema as Record<string, unknown>).filter((v): v is PgTable => is(v, PgTable));

  it.each(tables.map((t) => [getTableName(t), t] as const))("app.%s columns and nullability", async (name, table) => {
    expect(getTableConfig(table).schema).toBe("app");
    const cols = await sql<{ column_name: string; is_nullable: string }[]>`
      select column_name, is_nullable from information_schema.columns where table_schema = 'app' and table_name = ${name}`;
    expect(cols.length, `table app.${name} missing`).toBeGreaterThan(0);
    const db = new Map(cols.map((c) => [c.column_name, c.is_nullable === "YES"]));
    for (const column of Object.values(getTableColumns(table))) {
      // Keys are camelCase in TS; the client maps them with `casing: "snake_case"`.
      const dbName = column.keyAsName ? column.name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`) : column.name;
      expect(db.has(dbName), `column ${name}.${dbName}`).toBe(true);
      expect(db.get(dbName), `nullability of ${name}.${dbName}`).toBe(!column.notNull);
    }
    expect(db.size, `app.${name} has columns the mirror lacks`).toBe(Object.keys(getTableColumns(table)).length);
  });

  it("covers every app table", async () => {
    const rows = await sql`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'app' and c.relkind in ('r','p') and not c.relispartition order by 1`;
    expect(rows.map((r) => r.relname).sort()).toEqual(tables.map((t) => getTableName(t)).sort());
  });
});
