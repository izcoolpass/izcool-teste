-- =============================================================================================
-- D142 · Histórico de pausas das parcerias e das lojas.
--
--   * app.partnership_status_history   one row per status change of a partnership (school ↔ store) or of a
--                                       store as a whole (admin pause/block). Written by AFTER triggers, so
--                                       every path (sessions under RLS, privileged server, admin function)
--                                       records in the SAME transaction as the change.
--   * Backfill from app.audit_logs ('partnership.status', 'partner.status'); re-runnable.
--
-- Read only on the privileged connection (admin statistics). Sessions get no grant; RLS on, no policy.
-- =============================================================================================

create table if not exists app.partnership_status_history (
  id             uuid primary key default gen_random_uuid(),
  -- CASCADE, not RESTRICT: the history is derived from its partnership/store and must not block the rare delete
  -- of one (test cleanup, demo reset); the audit chain keeps the original record.
  partner_id     uuid not null references app.partners (id) on delete cascade,
  -- Both null on a store-level row (the store itself paused or blocked by the admin).
  partnership_id uuid references app.partnerships (id) on delete cascade,
  school_id      uuid references app.schools (id) on delete cascade,
  status         text not null check (status in ('pending', 'active', 'paused', 'ended', 'blocked')),
  previous       text check (previous in ('pending', 'active', 'paused', 'ended', 'blocked')),
  changed_at     timestamptz not null default clock_timestamp(),
  changed_by     uuid references app.accounts (id) on delete set null,
  source         text not null default 'trigger' check (source in ('trigger', 'audit_backfill')),
  constraint partnership_status_history_scope check ((partnership_id is null) = (school_id is null))
);
create index if not exists partnership_status_history_partnership_idx
  on app.partnership_status_history (partnership_id, changed_at) where partnership_id is not null;
create index if not exists partnership_status_history_partner_idx on app.partnership_status_history (partner_id, changed_at);
create index if not exists partnership_status_history_school_idx on app.partnership_status_history (school_id) where school_id is not null;
create index if not exists partnership_status_history_changed_by_idx on app.partnership_status_history (changed_by) where changed_by is not null;
create index if not exists partnership_status_history_changed_at_idx on app.partnership_status_history (changed_at);

alter table app.partnership_status_history enable row level security;
revoke all on app.partnership_status_history from public, anon, authenticated;

-- Triggers ------------------------------------------------------------------------------------
create or replace function app_private.record_partnership_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return null;
  end if;
  insert into app.partnership_status_history (partner_id, partnership_id, school_id, status, previous, changed_by)
  values (new.partner_id, new.id, new.school_id, new.status::text,
          case when tg_op = 'UPDATE' then old.status::text end, (select auth.uid()));
  return null;
end;
$$;
drop trigger if exists partnerships_status_history on app.partnerships;
create trigger partnerships_status_history after insert or update of status on app.partnerships
  for each row execute function app_private.record_partnership_status();

create or replace function app_private.record_partner_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is not distinct from old.status then
    return null;
  end if;
  insert into app.partnership_status_history (partner_id, status, previous, changed_by)
  values (new.id, new.status::text, old.status::text, (select auth.uid()));
  return null;
end;
$$;
drop trigger if exists partners_status_history on app.partners;
create trigger partners_status_history after update of status on app.partners
  for each row execute function app_private.record_partner_status();

-- Backfill from the audit chain (only rows whose target still exists) ---------------------------
insert into app.partnership_status_history (partner_id, partnership_id, school_id, status, previous, changed_at, changed_by, source)
select p.partner_id, p.id, p.school_id, a.after ->> 'status', a.before ->> 'status', a.created_at, a.actor_account_id, 'audit_backfill'
  from app.audit_logs a
  join app.partnerships p on p.id = a.entity_id
 where a.action = 'partnership.status'
   and a.after ->> 'status' in ('pending', 'active', 'paused', 'ended')
   and not exists (select 1 from app.partnership_status_history h
                    where h.source = 'audit_backfill' and h.partnership_id = p.id and h.changed_at = a.created_at);

insert into app.partnership_status_history (partner_id, status, previous, changed_at, changed_by, source)
select s.id, a.after ->> 'status', a.before ->> 'status', a.created_at, a.actor_account_id, 'audit_backfill'
  from app.audit_logs a
  join app.partners s on s.id = a.entity_id
 where a.action = 'partner.status'
   and a.after ->> 'status' in ('pending', 'active', 'paused', 'blocked')
   and not exists (select 1 from app.partnership_status_history h
                    where h.source = 'audit_backfill' and h.partnership_id is null and h.partner_id = s.id and h.changed_at = a.created_at);

select app_private.lock_down_functions();
