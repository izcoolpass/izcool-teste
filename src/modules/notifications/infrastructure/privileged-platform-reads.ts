import "server-only";
import { sql } from "drizzle-orm";
import { executorOf } from "@/shared/infrastructure/db/executor";
import { withSystemTransaction } from "@/shared/infrastructure/db/privileged";
import type { Viewer } from "../application/ports";

/**
 * The sends and the push controls have no session access (no policy), so the admin screens read them here, as the table
 * owner. The acting account is set as the transaction's JWT subject and every query is guarded in SQL
 * (`app.is_super_admin()`, or a school the caller manages), so a page that forgets `requireActor` still reads nothing.
 */

export interface SendRow {
  id: string;
  source: string;
  title: string;
  audience: unknown;
  createdAt: string;
  recipients: number;
  pushQueued: number;
  skippedCap: number;
  devicesTargeted: number;
  delivered: number;
  failed: number;
  removed: number;
  displayed: number;
  clicked: number;
  /** Notices of the send the person already read in the inbox. */
  readInInbox: number;
}

export interface PlatformPushSettings {
  pausedAll: boolean;
  pausedSources: string[];
  maxWeeklyCap: number;
}

export interface SchoolPushControl {
  /** The school's own cap (it applies up to `maxWeeklyCap`). */
  weeklyCap: number;
  locked: boolean;
  maxWeeklyCap: number;
}

const n = (v: unknown) => Number(v ?? 0);
const context = (viewer: Viewer, purpose: string) => ({ actorAccountId: viewer.accountId, requestIp: viewer.requestIp ?? undefined, purpose });

/** The newest sends with their counters, for the super admin's "Avisos" screen. */
export function recentSends(viewer: Viewer, limit = 20): Promise<SendRow[]> {
  return withSystemTransaction(context(viewer, "admin: read recent notification sends"), async (tx) => {
    const rows = await executorOf(tx).execute<Record<string, unknown>>(sql`
      select s.id, s.source, s.title, s.audience, s.created_at::text as created_at, s.recipients, s.push_queued, s.skipped_cap,
             s.devices_targeted, s.delivered, s.failed, s.removed, s.displayed, s.clicked,
             (select count(*)::int from app.notifications nn where nn.send_id = s.id and nn.read_at is not null) as read_in_inbox
        from app.notification_sends s
       where app.is_super_admin()
       order by s.created_at desc
       limit ${Math.max(1, Math.min(Math.trunc(limit), 100))}`);
    return rows.map((r) => ({
      id: String(r.id), source: String(r.source), title: String(r.title), audience: r.audience, createdAt: String(r.created_at),
      recipients: n(r.recipients), pushQueued: n(r.push_queued), skippedCap: n(r.skipped_cap), devicesTargeted: n(r.devices_targeted),
      delivered: n(r.delivered), failed: n(r.failed), removed: n(r.removed), displayed: n(r.displayed), clicked: n(r.clicked), readInInbox: n(r.read_in_inbox),
    }));
  });
}

/** The platform's push switches; null when the caller is not the super admin. */
export function platformPushSettings(viewer: Viewer): Promise<PlatformPushSettings | null> {
  return withSystemTransaction(context(viewer, "admin: read platform push settings"), async (tx) => {
    const [row] = await executorOf(tx).execute<{ paused_all: boolean; paused_sources: string[]; max_weekly_cap: number }>(sql`
      select paused_all, paused_sources, max_weekly_cap::int as max_weekly_cap from app.platform_push_settings where app.is_super_admin()`);
    return row ? { pausedAll: row.paused_all, pausedSources: row.paused_sources, maxWeeklyCap: n(row.max_weekly_cap) } : null;
  });
}

/** One school's cap, lock and the platform maximum; null unless the caller is the super admin or manages that school. */
export function schoolPushControl(viewer: Viewer, schoolId: string): Promise<SchoolPushControl | null> {
  return withSystemTransaction(context(viewer, "read school push cap and lock"), async (tx) => {
    const [row] = await executorOf(tx).execute<{ weekly_push_cap: number; push_cap_locked: boolean; max_weekly_cap: number }>(sql`
      select ss.weekly_push_cap::int as weekly_push_cap, ss.push_cap_locked, p.max_weekly_cap::int as max_weekly_cap
        from app.school_settings ss cross join app.platform_push_settings p
       where ss.school_id = ${schoolId}::uuid and ${schoolId}::uuid in (select app.managed_school_ids())`);
    return row ? { weeklyCap: n(row.weekly_push_cap), locked: row.push_cap_locked, maxWeeklyCap: n(row.max_weekly_cap) } : null;
  });
}
