-- =============================================================================================
-- D160 · Dependentes: aviso de remoção, histórico da instituição e pedido para liberar vaga travada.
--
--   * school_settings.dependent_slot_requests_enabled (default false): the per-institution switch of the
--     request form. The institution's school_admin (school_settings_update policy, administered schools) and
--     the super admin turn it; it is not a commercial setting, so school_settings_guard leaves it alone.
--   * app.dependent_slot_requests: one request per lock (unique slot + lock end) and at most one pending per
--     slot (partial unique index). Written only on the privileged connection (the use case checks the D160
--     rules under the slot lock); sessions only read: the holder their own, the staff of the school theirs.
--   * audit_logs: the staff of a school (school_staff too) read the dependent rows of their school, which
--     the institution history shows. Other audit rows stay school_admin / super admin only.
--   * members_cascade_to_dependents (same signature, trigger only) audits `dependent.suspended` when a
--     dependent is suspended with the holder (D18), for the history.
--   No new function is callable by sessions: nothing to add to the lock_down_functions allowlist.
-- =============================================================================================

-- 1. The switch --------------------------------------------------------------------------------------
alter table app.school_settings add column if not exists dependent_slot_requests_enabled boolean not null default false;
grant update (dependent_slot_requests_enabled) on app.school_settings to authenticated;

-- 2. Requests to free a locked slot ------------------------------------------------------------------
create table if not exists app.dependent_slot_requests (
  id                uuid primary key default gen_random_uuid(),
  school_id         uuid not null references app.schools (id) on delete restrict,
  slot_id           uuid not null,
  holder_member_id  uuid not null,
  -- The removed dependent whose approval started the lock.
  removed_member_id uuid not null references app.dependent_links (member_id) on delete restrict,
  -- The end of the lock this request is about (copied from the slot in SQL).
  lock_until        timestamptz not null,
  reason            text not null check (char_length(reason) between 10 and 500),
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decision_reason   text check (decision_reason is null or char_length(decision_reason) between 10 and 300),
  requested_by      uuid references app.accounts (id) on delete set null,
  decided_by        uuid references app.accounts (id) on delete set null,
  decided_at        timestamptz,
  created_at        timestamptz not null default now(),
  constraint dependent_slot_requests_slot_school_fk foreign key (slot_id, school_id) references app.dependent_slots (id, school_id) on delete restrict,
  constraint dependent_slot_requests_slot_holder_fk foreign key (slot_id, holder_member_id) references app.dependent_slots (id, holder_member_id) on delete restrict,
  constraint dependent_slot_requests_decision check ((status = 'pending') = (decided_at is null)),
  constraint dependent_slot_requests_rejection check (status <> 'rejected' or decision_reason is not null),
  constraint dependent_slot_requests_one_per_lock unique (slot_id, lock_until)
);
create unique index if not exists dependent_slot_requests_pending_key on app.dependent_slot_requests (slot_id) where status = 'pending';
create index if not exists dependent_slot_requests_school_idx on app.dependent_slot_requests (school_id, created_at desc);
create index if not exists dependent_slot_requests_school_pending_idx on app.dependent_slot_requests (school_id, created_at) where status = 'pending';
create index if not exists dependent_slot_requests_holder_idx on app.dependent_slot_requests (holder_member_id);
create index if not exists dependent_slot_requests_slot_holder_idx on app.dependent_slot_requests (slot_id, holder_member_id);
create index if not exists dependent_slot_requests_removed_member_idx on app.dependent_slot_requests (removed_member_id);
create index if not exists dependent_slot_requests_requested_by_idx on app.dependent_slot_requests (requested_by) where requested_by is not null;
create index if not exists dependent_slot_requests_decided_by_idx on app.dependent_slot_requests (decided_by) where decided_by is not null;

alter table app.dependent_slot_requests enable row level security;
revoke all on app.dependent_slot_requests from public, anon, authenticated;
grant select on app.dependent_slot_requests to authenticated;
select app_private.reset_policies('dependent_slot_requests');
create policy dependent_slot_requests_read on app.dependent_slot_requests for select to authenticated
  using (holder_member_id in (select app.my_member_ids()) or school_id in (select app.managed_school_ids()));

-- 3. The institution history: staff of the school read its dependent audit rows -----------------------
drop policy if exists audit_logs_dependents_read on app.audit_logs;
create policy audit_logs_dependents_read on app.audit_logs for select to authenticated
  using (split_part(action, '.', 1) in ('dependent', 'dependent_slot') and school_id in (select app.managed_school_ids()));

-- 4. D18 / D144: the live dependents follow their holder; D160: a suspension is audited for the history --
create or replace function app_private.members_cascade_to_dependents()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  if new.kind in ('student', 'employee') and new.status is distinct from old.status
     and new.status in ('suspended', 'cancelled', 'graduated', 'dismissed') then
    for r in
      update app.members d
         set status = case when new.status in ('graduated', 'dismissed') then 'cancelled'::app.member_status else new.status end
        from app.dependent_links l
       where l.holder_member_id = new.id
         and l.member_id = d.id
         and l.status in ('pending', 'approved')
         and d.status = 'active'
      returning d.id, d.school_id
    loop
      if new.status = 'suspended' then
        perform app.write_audit('dependent.suspended', 'dependent', r.id, r.school_id, null, null,
          jsonb_build_object('member_id', r.id, 'holder_member_id', new.id,
                             'by', case when (select auth.uid()) is null then 'system' when app.is_super_admin() then 'platform' else 'institution' end),
          null);
      end if;
    end loop;
  end if;
  return new;
end;
$$;
