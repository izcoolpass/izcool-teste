import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withUserTransaction, type SessionIdentity } from "@/shared/infrastructure/db/session";
import { toLogoWebp } from "@/shared/infrastructure/image/logo";
import type { LogoProcessor, SchoolSettingsStore } from "../application/settings-ports";
import { LOGO_MIN_SOURCE, LOGO_OUTPUT, logoUrl, type ValueCaptureMode } from "../domain/settings";
import { isCurrentLogoSql, setLogoSql, updateSettingsSql } from "./settings-sql";

const identity = (actor: { accountId: string; requestIp: string | null }) => ({ accountId: actor.accountId, requestIp: actor.requestIp ?? undefined });

/** Every write runs as the coordinator's own session — no privileged connection for the row. */
export const schoolSettingsStore: SchoolSettingsStore = {
  update: (actor, input) => withUserTransaction(identity(actor), (tx) => updateSettingsSql(executorOf(tx), actor.schoolId, input)),

  setLogo: (actor, path, upload) =>
    withUserTransaction(identity(actor), async (tx) => {
      const outcome = await setLogoSql(executorOf(tx), actor.schoolId, path);
      if (outcome !== "not_found") await upload();
      return outcome;
    }),

  isCurrentLogo: (viewer, schoolId, path) => withUserTransaction(identity(viewer), (tx) => isCurrentLogoSql(executorOf(tx), schoolId, path)),
};

export const logoProcessor: LogoProcessor = {
  logo: (bytes) => toLogoWebp(bytes, { size: LOGO_OUTPUT, minSide: LOGO_MIN_SOURCE }),
};

export interface SchoolSettingsView {
  schoolName: string;
  /** Member code prefix, for the preview card. */
  prefix: string;
  brandColor: string;
  valueCaptureMode: ValueCaptureMode;
  whatsapp: string | null;
  logoUrl: string | null;
  /** D150: promotion alerts per person per week. */
  weeklyPushCap: number;
}

/** The configuration screen, as the viewer's session (RLS: staff of the school). */
export async function schoolSettings(viewer: SessionIdentity, schoolId: string): Promise<SchoolSettingsView | null> {
  const [row] = await withUserTransaction(viewer, (tx) =>
    tx.execute<{ name: string; member_code_prefix: string; brand_color: string; value_capture_mode: ValueCaptureMode; whatsapp_number: string | null; logo_path: string | null; weekly_push_cap: number }>(sql`
      select s.name, s.member_code_prefix, ss.brand_color, ss.value_capture_mode::text as value_capture_mode, ss.whatsapp_number, ss.logo_path, ss.weekly_push_cap::int as weekly_push_cap
        from app.schools s join app.school_settings ss on ss.school_id = s.id
       where s.id = ${schoolId}`),
  );
  if (!row) return null;
  return {
    schoolName: row.name,
    prefix: row.member_code_prefix,
    brandColor: row.brand_color,
    valueCaptureMode: row.value_capture_mode,
    whatsapp: row.whatsapp_number,
    logoUrl: row.logo_path ? logoUrl(row.logo_path) : null,
    weeklyPushCap: Number(row.weekly_push_cap),
  };
}
