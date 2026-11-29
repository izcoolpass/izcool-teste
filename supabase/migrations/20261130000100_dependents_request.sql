-- =============================================================================================
-- D144 · Dependentes: o titular pede, a escola ou o RH aprova.
--
--   * dependent_slots.holder_kind accepts 'employee' too (D144 revokes the part of D48 that forbade it).
--     The composite FK (holder_member_id, school_id, holder_kind) → members keeps working; existing
--     rows (all 'student') stay valid. Slots are never deleted.
--   * school_settings.dependents_enabled (default false): only the super admin turns it on, per
--     institution (column grant + the commercial-settings guard below).
--   * The student slot trigger (members_create_slots) stays; the request use case creates the missing
--     slots of a holder on demand (employees, or a school that changed its layout), idempotently.
--   * members_cascade_to_dependents now also follows employees (suspended, cancelled, dismissed).
--   * dependent_links_decide: a PENDING request can be withdrawn (pending → removed) and a removed
--     or rejected person can ask again (removed|rejected → pending), reusing the member row.
--   * No session writes app.dependent_links any more (the privileged store does): the column grant and
--     the update policy of 20260928000800 are revoked. As a second lock for D99, a decision made with a
--     session (auth.uid() set) on a request of the actor's own household is refused.
--   No new function is callable by sessions: nothing to add to the lock_down_functions allowlist.
-- =============================================================================================

-- 1. holder_kind: student or employee ------------------------------------------------------------
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'app.dependent_slots'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%holder_kind%'
  loop
    execute format('alter table app.dependent_slots drop constraint %I', c);
  end loop;
end $$;
alter table app.dependent_slots add constraint dependent_slots_holder_kind_check check (holder_kind in ('student', 'employee'));

-- 2. dependents_enabled: super admin only ----------------------------------------------------------
alter table app.school_settings add column if not exists dependents_enabled boolean not null default false;
grant update (dependents_enabled) on app.school_settings to authenticated;

create or replace function app_private.school_settings_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not app.is_super_admin() and (
       new.free_dependents, new.paid_slots, new.dependent_billing_cycle, new.promo_approval_mode, new.monthly_promo_cap, new.weekly_push_cap, new.dependents_enabled
     ) is distinct from (
       old.free_dependents, old.paid_slots, old.dependent_billing_cycle, old.promo_approval_mode, old.monthly_promo_cap, old.weekly_push_cap, old.dependents_enabled
     ) then
    raise exception 'commercial settings are managed by the platform' using errcode = '42501';
  end if;
  if new.logo_path is not null and split_part(new.logo_path, '/', 1) <> new.school_id::text then
    raise exception 'logo must live in the school folder' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- 3. D18 / D144: the live dependents follow their holder (student or employee) ----------------------
create or replace function app_private.members_cascade_to_dependents()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind in ('student', 'employee') and new.status is distinct from old.status
     and new.status in ('suspended', 'cancelled', 'graduated', 'dismissed') then
    update app.members d
       set status = case when new.status in ('graduated', 'dismissed') then 'cancelled'::app.member_status else new.status end
      from app.dependent_links l
     where l.holder_member_id = new.id
       and l.member_id = d.id
       and l.status in ('pending', 'approved')
       and d.status = 'active';
  end if;
  return new;
end;
$$;

-- 4. Transitions of a request ------------------------------------------------------------------------
create or replace function app_private.dependent_links_decide()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  if old.status = 'pending' and new.status in ('approved', 'rejected') then
    -- D99, second lock: nobody decides a request of their own family (the use case checks it first).
    if (select auth.uid()) is not null
       and (new.member_id in (select app.my_household_member_ids()) or new.holder_member_id in (select app.my_household_member_ids())) then
      raise exception 'nobody decides a request of their own family' using errcode = '42501';
    end if;
    new.decided_by := coalesce(new.decided_by, (select auth.uid()));
    new.decided_at := now();
    if new.status = 'approved' then
      update app.dependent_slots set cpf_locked_until = now() + interval '6 months' where id = new.slot_id;
      update app.members set activated_at = coalesce(activated_at, now()) where id = new.member_id;
    else
      update app.members set status = 'cancelled' where id = new.member_id and status = 'active';
    end if;
  elsif old.status = 'pending' and new.status = 'removed' then
    -- Withdrawn before any decision: nothing was locked.
    new.decided_by := coalesce(new.decided_by, (select auth.uid()));
    new.decided_at := now();
    update app.members set status = 'cancelled' where id = new.member_id and status = 'active';
  elsif old.status = 'approved' and new.status = 'removed' then
    update app.members set status = 'cancelled' where id = new.member_id and status = 'active';
  elsif old.status in ('rejected', 'removed') and new.status = 'pending' then
    -- Re-request of a previously rejected or removed person reuses the member row (DATA-ARCH §3.2 #3).
    new.decided_by := null;
    new.decided_at := null;
    new.rejection_reason := null;
    new.requested_at := now();
  else
    raise exception 'invalid dependent transition % → %', old.status, new.status using errcode = 'P0001', hint = 'invalid_transition';
  end if;
  return new;
end;
$$;

-- 5. No session write path on the links: everything goes through the privileged store ------------------
revoke update on app.dependent_links from authenticated;
revoke update (status, rejection_reason) on app.dependent_links from authenticated;
drop policy if exists dependent_links_decide on app.dependent_links;

select app_private.lock_down_functions();
