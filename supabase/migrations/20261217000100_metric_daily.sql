-- =============================================================================================
-- D174 · Daily metrics: totals per day, never a person
--
--   * app.metric_daily: one row per day, metric, institution, store, offer and detail. The keys come from the
--     catalog in src/shared/domain/metrics.ts; the CHECKs refuse free text, so nothing typed by a person fits.
--   * app.metric_days: the days whose end-of-day snapshot was taken, to tell "zero" from "not collected".
--   * app.metric_visibility: what the super admin changed from the catalog's default, per role.
--
-- The totals are derived data, so they leave with the institution, store or offer (ON DELETE CASCADE): they must
-- never be what stops a deletion. Redemptions already RESTRICT it where the history matters.
-- =============================================================================================

create table if not exists app.metric_daily (
  day        date   not null,
  metric     text   not null check (metric ~ '^[a-z0-9_]+\.[a-z0-9_]+$' and length(metric) <= 60),
  school_id  uuid   references app.schools (id) on delete cascade,
  partner_id uuid   references app.partners (id) on delete cascade,
  benefit_id uuid   references app.benefits (id) on delete cascade,
  dimension  text   not null default '' check (dimension ~ '^[a-z_]{0,30}$'),
  detail     text   not null default '' check (detail ~ '^[a-z0-9_.:-]{0,60}$'),
  value      bigint not null,
  constraint metric_daily_key unique nulls not distinct (metric, day, school_id, partner_id, benefit_id, dimension, detail),
  constraint metric_daily_detail check ((dimension = '') = (detail = ''))
);

create index if not exists metric_daily_day_idx on app.metric_daily (day);
create index if not exists metric_daily_school_idx on app.metric_daily (school_id, metric, day) where school_id is not null;
create index if not exists metric_daily_partner_idx on app.metric_daily (partner_id, metric, day) where partner_id is not null;
create index if not exists metric_daily_benefit_idx on app.metric_daily (benefit_id) where benefit_id is not null;

create table if not exists app.metric_days (
  day          date primary key,
  collected_at timestamptz not null default now()
);

create table if not exists app.metric_visibility (
  role       app.app_role not null check (role <> 'super_admin'),
  metric     text not null check (metric ~ '^[a-z0-9_]+\.[a-z0-9_]+$' and length(metric) <= 60),
  dimension  text not null default '' check (dimension ~ '^[a-z_]{0,30}$'),
  visible    boolean not null,
  updated_by uuid references app.accounts (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (role, metric, dimension)
);

create index if not exists metric_visibility_updated_by_idx on app.metric_visibility (updated_by) where updated_by is not null;

-- No policy and no grant: only privileged code reads or writes them.
alter table app.metric_daily enable row level security;
alter table app.metric_days enable row level security;
alter table app.metric_visibility enable row level security;
revoke all on app.metric_daily, app.metric_days, app.metric_visibility from public, anon, authenticated;
select app_private.reset_policies('metric_daily');
select app_private.reset_policies('metric_days');
select app_private.reset_policies('metric_visibility');
