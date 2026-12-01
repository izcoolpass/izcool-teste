import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withUserTransaction } from "@/shared/infrastructure/db/session";
import type { PlatformNoticeStore, PlatformSendOutcome } from "../application/platform-ports";
import type { Viewer } from "../application/ports";

const identity = (v: Viewer) => ({ accountId: v.accountId, requestIp: v.requestIp ?? undefined });
const json = (value: unknown) => sql`${JSON.stringify(value)}::text::jsonb`;
const textArray = (values: readonly string[]) => (values.length === 0 ? sql`'{}'::text[]` : sql`array[${sql.join(values.map((v) => sql`${v}::text`), sql`, `)}]::text[]`);

/** As the super admin's own session: the session has no table access here, only these definer functions, each guarded by `app.is_super_admin()`. */
export const platformNoticeStore: PlatformNoticeStore = {
  audience: (viewer, audience) =>
    withUserTransaction(identity(viewer), async (tx) => {
      const [row] = await executorOf(tx).execute<{ accounts: number; devices: number }>(sql`select accounts, devices from app.platform_notice_audience(${json(audience)})`);
      return { accounts: Number(row?.accounts ?? 0), devices: Number(row?.devices ?? 0) };
    }),

  send: (viewer, input) =>
    withUserTransaction(identity(viewer), async (tx): Promise<PlatformSendOutcome> => {
      const [row] = await executorOf(tx).execute<{ status: string; recipients: number; push_queued: number }>(sql`
        select status, recipients, push_queued
          from app.send_platform_notice(${input.kind}::text, ${input.title}::text, ${input.body}::text, ${input.link}::text, ${json(input.audience)})`);
      return row?.status === "ok" ? { status: "ok", recipients: Number(row.recipients), pushQueued: Number(row.push_queued) } : { status: "empty" };
    }),

  setPushSettings: (viewer, input) =>
    withUserTransaction(identity(viewer), async (tx) => {
      await executorOf(tx).execute(sql`select app.set_platform_push_settings(${input.pausedAll}::boolean, ${textArray(input.pausedSources)}, ${input.maxWeeklyCap}::smallint)`);
    }),

  setSchoolPushCap: (viewer, input) =>
    withUserTransaction(identity(viewer), async (tx) => {
      await executorOf(tx).execute(sql`select app.set_school_push_cap(${input.schoolId}::uuid, ${input.cap}::smallint, ${input.locked}::boolean)`);
    }),
};
