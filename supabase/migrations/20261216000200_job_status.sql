-- =============================================================================================
-- D173 · Daily jobs: when each one last ran and last worked
--
--   * app.job_status: one row per job in vercel.json, overwritten at every run, so it never grows.
--     Read by /admin/sistema and by /api/health/jobs (the uptime monitor).
--   * tracked_since: a job that never ran is late only a day after this table exists.
-- =============================================================================================

create table if not exists app.job_status (
  job           text primary key check (job ~ '^[a-z-]{2,40}$'),
  tracked_since timestamptz not null default now(),
  last_run_at   timestamptz,
  last_ok_at    timestamptz,
  last_error    text check (char_length(last_error) <= 300)
);

insert into app.job_status (job)
values ('outbox'), ('maintenance'), ('photos'), ('retention'), ('push'), ('monthly-report')
on conflict (job) do nothing;

-- No policy and no grant: only privileged code reads or writes it.
alter table app.job_status enable row level security;
revoke all on app.job_status from public, anon, authenticated;
select app_private.reset_policies('job_status');
