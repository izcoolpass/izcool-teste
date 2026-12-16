import { sql } from "drizzle-orm";
import type { SqlExecutor } from "@/shared/infrastructure/db/executor";
import type { SystemStatus } from "../application/system-status";
import type { JobName, JobRow } from "../domain/jobs";

const iso = (value: unknown): string | null => (value ? new Date(value as string).toISOString() : null);

export async function jobRowsSql(tx: SqlExecutor): Promise<JobRow[]> {
  const rows = await tx.execute<Record<string, unknown>>(sql`select job, tracked_since, last_run_at, last_ok_at, last_error from app.job_status`);
  return rows.map((r) => ({
    job: String(r.job),
    trackedSince: iso(r.tracked_since)!,
    lastRunAt: iso(r.last_run_at),
    lastOkAt: iso(r.last_ok_at),
    lastError: (r.last_error as string | null) ?? null,
  }));
}

/** `error` null = it worked. The last good run survives a failure. */
export async function recordJobRunSql(tx: SqlExecutor, job: JobName, error: string | null): Promise<void> {
  await tx.execute(sql`
    insert into app.job_status as j (job, last_run_at, last_ok_at, last_error)
    values (${job}, now(), case when ${error}::text is null then now() end, ${error}::text)
    on conflict (job) do update set last_run_at = excluded.last_run_at, last_ok_at = coalesce(excluded.last_ok_at, j.last_ok_at), last_error = excluded.last_error`);
}

export async function systemStatusSql(tx: SqlExecutor): Promise<SystemStatus> {
  const [jobs, [mail], [week]] = await Promise.all([
    jobRowsSql(tx),
    tx.execute<Record<string, unknown>>(sql`
      select count(*) filter (where status = 'pending')::int as waiting,
             min(created_at) filter (where status = 'pending') as oldest,
             count(*) filter (where status in ('failed', 'dead') and processed_at > now() - interval '30 days')::int as failed
        from app.outbox`),
    tx.execute<Record<string, unknown>>(sql`
      select coalesce(sum(occurrences) filter (where kind = 'app.error'), 0)::int as errors,
             coalesce(sum(occurrences) filter (where kind = 'user.error_report'), 0)::int as reports,
             coalesce(sum(occurrences) filter (where severity = 'critical' and resolved_at is null), 0)::int as critical
        from app.security_events where last_seen_at > now() - interval '7 days'`),
  ]);
  return {
    jobs,
    emails: { waiting: Number(mail?.waiting ?? 0), oldestWaitingAt: iso(mail?.oldest), failed: Number(mail?.failed ?? 0) },
    week: { errors: Number(week?.errors ?? 0), reports: Number(week?.reports ?? 0), critical: Number(week?.critical ?? 0) },
  };
}
