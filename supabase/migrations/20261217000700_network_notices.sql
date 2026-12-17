-- =============================================================================================
-- D181 · Notices to a network's administrators, each of which they can switch off
--
--   * app.network_notice_prefs: per account and network, three switches (an institution paused, reactivated or
--     closed; the member limit close to its end; the month's summary). No row = all on. A session reads and writes
--     only its own rows, for networks it administers.
--   * app.network_capacity_notices: the institutions already told that they are near the limit (one notice per
--     crossing; the daily step deletes the row when the unit drops below it). No session access.
--   * app.network_monthly_notices: marker of the month's summary, one row per month, account and network. No session access.
--   * AFTER UPDATE OF status trigger on app.schools: tells the network's active administrators whose switch is on.
--     The text names the institution and the time only, never a person (D99).
-- =============================================================================================

-- 1. Preferences -------------------------------------------------------------------------------------
create table if not exists app.network_notice_prefs (
  account_id      uuid not null references app.accounts (id) on delete cascade,
  network_id      uuid not null references app.networks (id) on delete cascade,
  unit_status     boolean not null default true,
  capacity        boolean not null default true,
  monthly_summary boolean not null default true,
  updated_at      timestamptz not null default now(),
  primary key (account_id, network_id)
);
create index if not exists network_notice_prefs_network_idx on app.network_notice_prefs (network_id);

alter table app.network_notice_prefs enable row level security;
revoke all on app.network_notice_prefs from public, anon, authenticated;
grant select on app.network_notice_prefs to authenticated;
grant insert (account_id, network_id, unit_status, capacity, monthly_summary) on app.network_notice_prefs to authenticated;
grant update (unit_status, capacity, monthly_summary, updated_at) on app.network_notice_prefs to authenticated;
select app_private.reset_policies('network_notice_prefs');
create policy network_notice_prefs_read on app.network_notice_prefs for select to authenticated
  using (account_id = (select auth.uid()) and network_id in (select app.administered_network_ids()));
create policy network_notice_prefs_insert on app.network_notice_prefs for insert to authenticated
  with check (account_id = (select auth.uid()) and network_id in (select app.administered_network_ids()));
create policy network_notice_prefs_update on app.network_notice_prefs for update to authenticated
  using (account_id = (select auth.uid()) and network_id in (select app.administered_network_ids()))
  with check (account_id = (select auth.uid()) and network_id in (select app.administered_network_ids()));

-- 2. Markers (privileged code only) ---------------------------------------------------------------------
create table if not exists app.network_capacity_notices (
  school_id   uuid primary key references app.schools (id) on delete cascade,
  network_id  uuid not null references app.networks (id) on delete cascade,
  notified_at timestamptz not null default now()
);
create index if not exists network_capacity_notices_network_idx on app.network_capacity_notices (network_id);

create table if not exists app.network_monthly_notices (
  report_month date not null check (extract(day from report_month) = 1),
  account_id   uuid not null references app.accounts (id) on delete cascade,
  network_id   uuid not null references app.networks (id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (report_month, account_id, network_id)
);
create index if not exists network_monthly_notices_account_idx on app.network_monthly_notices (account_id);
create index if not exists network_monthly_notices_network_idx on app.network_monthly_notices (network_id);

alter table app.network_capacity_notices enable row level security;
alter table app.network_monthly_notices enable row level security;
revoke all on app.network_capacity_notices, app.network_monthly_notices from public, anon, authenticated;
select app_private.reset_policies('network_capacity_notices');
select app_private.reset_policies('network_monthly_notices');

-- 3. An institution of a network is paused, reactivated or closed -----------------------------------------
create or replace function app_private.notify_network_unit_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_when text := to_char(now() at time zone coalesce(new.time_zone, 'America/Sao_Paulo'), 'DD/MM/YYYY "às" HH24:MI');
  v_title text;
  v_body text;
begin
  if new.network_id is null or new.status is not distinct from old.status then
    return null;
  end if;
  if new.status = 'suspended' then
    v_title := 'Instituição pausada: ' || new.name;
    v_body := new.name || ' foi pausada em ' || v_when || '. Enquanto estiver pausada, as carteirinhas dela não valem no balcão das lojas.';
  elsif new.status = 'cancelled' then
    v_title := 'Instituição encerrada: ' || new.name;
    v_body := new.name || ' foi encerrada em ' || v_when || '. O encerramento não tem volta: as carteirinhas dela deixam de valer.';
  elsif old.status = 'suspended' and new.status in ('active', 'trial') then
    v_title := 'Instituição reativada: ' || new.name;
    v_body := new.name || ' foi reativada em ' || v_when || '. As carteirinhas dela voltam a valer no balcão das lojas.';
  else
    return null;
  end if;
  insert into app.notifications (account_id, kind, title, body, deep_link)
  select ra.account_id, 'network_unit_status', left(v_title, 120), left(v_body, 500), '/rede/unidades/' || new.id
    from app.role_assignments ra
    join app.accounts a on a.id = ra.account_id and a.status = 'active'
    join app.networks n on n.id = ra.network_id and n.status = 'active'
    left join app.network_notice_prefs p on p.account_id = ra.account_id and p.network_id = ra.network_id
   where ra.role = 'network_admin' and ra.status = 'active' and ra.network_id = new.network_id
     and coalesce(p.unit_status, true);
  return null;
end;
$$;
revoke execute on function app_private.notify_network_unit_status() from public, anon, authenticated;

drop trigger if exists schools_notify_network on app.schools;
create trigger schools_notify_network after update of status on app.schools
  for each row when (old.status is distinct from new.status and new.network_id is not null)
  execute function app_private.notify_network_unit_status();
