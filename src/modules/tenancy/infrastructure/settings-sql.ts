import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { SchoolSettingsInput } from "../domain/settings";

/**
 * School configuration inside the caller's transaction, as the caller's own session: RLS lets only
 * the school's coordination update (`administered_school_ids`), the column grants and the guard
 * trigger keep commercial settings with the platform, and every change is audited (D91).
 */

type Before = { brand_color: string; value_capture_mode: string; whatsapp_number: string | null; logo_path: string | null; weekly_push_cap: number };

async function lockSettings(tx: SqlExecutor, schoolId: string): Promise<Before | null> {
  const [row] = await tx.execute<Before>(sql`
    select brand_color, value_capture_mode::text as value_capture_mode, whatsapp_number, logo_path, weekly_push_cap::int as weekly_push_cap
      from app.school_settings where school_id = ${schoolId} for update`);
  return row ?? null;
}

const audit = (tx: SqlExecutor, action: string, schoolId: string, before: object, after: object) =>
  tx.execute(sql`select app.write_audit(${action}, 'school', ${schoolId}::uuid, ${schoolId}::uuid, null,
    ${JSON.stringify(before)}::text::jsonb, ${JSON.stringify(after)}::text::jsonb, null)`);

export async function updateSettingsSql(tx: SqlExecutor, schoolId: string, input: SchoolSettingsInput): Promise<"ok" | "not_found"> {
  const before = await lockSettings(tx, schoolId);
  if (!before) return "not_found";
  const updated = await tx.execute(sql`
    update app.school_settings
       set brand_color = ${input.brandColor}, value_capture_mode = ${input.valueCaptureMode}::app.value_capture_mode,
           whatsapp_number = ${input.whatsapp}, weekly_push_cap = coalesce(${input.weeklyPushCap ?? null}::smallint, weekly_push_cap)
     where school_id = ${schoolId}
    returning school_id`);
  if (updated.length === 0) return "not_found";
  await audit(tx, "school.settings", schoolId,
    { brand_color: before.brand_color, value_capture_mode: before.value_capture_mode, whatsapp: before.whatsapp_number, weekly_push_cap: Number(before.weekly_push_cap) },
    { brand_color: input.brandColor, value_capture_mode: input.valueCaptureMode, whatsapp: input.whatsapp, weekly_push_cap: input.weeklyPushCap ?? Number(before.weekly_push_cap) });
  return "ok";
}

export async function setLogoSql(tx: SqlExecutor, schoolId: string, path: string | null): Promise<{ previous: string | null } | "not_found"> {
  const before = await lockSettings(tx, schoolId);
  if (!before) return "not_found";
  const updated = await tx.execute(sql`update app.school_settings set logo_path = ${path} where school_id = ${schoolId} returning school_id`);
  if (updated.length === 0) return "not_found";
  await audit(tx, "school.logo", schoolId, { logo_path: before.logo_path }, { logo_path: path });
  return { previous: before.logo_path };
}

/** RLS decides who may read the school's settings: its staff, its network, its members. */
export async function isCurrentLogoSql(tx: SqlExecutor, schoolId: string, path: string): Promise<boolean> {
  const rows = await tx.execute(sql`select 1 from app.school_settings where school_id = ${schoolId} and logo_path = ${path}`);
  return rows.length > 0;
}
