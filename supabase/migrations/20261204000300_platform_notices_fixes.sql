-- =============================================================================================
-- D155 · fixes found by the first integration run of 20261204000200 (applied files are never edited)
--
--   1. notification_sends.benefit_id: the offer push is queued by a BEFORE trigger on app.benefits, so on an INSERT
--      the benefit row does not exist yet when the send row is written. The FK is now checked at commit
--      (DEFERRABLE INITIALLY DEFERRED); ON DELETE SET NULL is unchanged.
--   2. school_settings_guard: a cap outside 0..7 is the CHECK constraint's error (23514), as before D155; the guard
--      only refuses a value inside that range that is above the platform maximum or changes a locked cap.
-- =============================================================================================

alter table app.notification_sends drop constraint if exists notification_sends_benefit_id_fkey;
alter table app.notification_sends add constraint notification_sends_benefit_id_fkey
  foreign key (benefit_id) references app.benefits (id) on delete set null deferrable initially deferred;

create or replace function app_private.school_settings_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not app.is_super_admin() then
    if (new.free_dependents, new.paid_slots, new.dependent_billing_cycle, new.promo_approval_mode, new.monthly_promo_cap, new.dependents_enabled)
       is distinct from
       (old.free_dependents, old.paid_slots, old.dependent_billing_cycle, old.promo_approval_mode, old.monthly_promo_cap, old.dependents_enabled) then
      raise exception 'commercial settings are managed by the platform' using errcode = '42501';
    end if;
    if new.push_cap_locked is distinct from old.push_cap_locked then
      raise exception 'the push cap lock is managed by the platform' using errcode = '42501';
    end if;
    if new.weekly_push_cap is distinct from old.weekly_push_cap and (
         old.push_cap_locked or (new.weekly_push_cap between 0 and 7 and new.weekly_push_cap > (select s.max_weekly_cap from app.platform_push_settings s))) then
      raise exception 'weekly push cap is locked or above the platform maximum' using errcode = '42501';
    end if;
  end if;
  if new.logo_path is not null and split_part(new.logo_path, '/', 1) <> new.school_id::text then
    raise exception 'logo must live in the school folder' using errcode = '42501';
  end if;
  return new;
end;
$$;
