-- =============================================================================================
-- D180 · Dependentes: regras do pedido para liberar vaga (muda a D160).
--
--   * school_settings.dependent_slot_wait_days (7, 15 or 30; default 7): how long after a removal, or after a
--     refusal of the same lock, the holder may ask. It was a fixed 30 days.
--   * school_settings.dependent_slot_limit_months (1, 3, 6 or 12; default 6): one APPROVED release per holder
--     (all slots together) every M months, counted from the decided_at of the last approved request. A refusal
--     does not use the limit. Both are set with the switch by the institution's school_admin (school_settings_update
--     policy) and the super admin; neither is commercial, so school_settings_guard leaves them alone.
--   * "One request per lock" is gone (a refused slot may be asked again): the unique (slot_id, lock_until) and the
--     one-pending-per-slot index are replaced by one pending request per HOLDER, across all slots. The slot_id
--     FK stays indexed by dependent_slot_requests_slot_holder_idx (slot_id, holder_member_id).
--   * An index for the limit: the last approved request of a holder.
--   No new function: nothing to add to the lock_down_functions allowlist.
-- =============================================================================================

-- 1. The rules ---------------------------------------------------------------------------------------
alter table app.school_settings
  add column if not exists dependent_slot_wait_days smallint not null default 7
    constraint school_settings_dependent_slot_wait_days_check check (dependent_slot_wait_days in (7, 15, 30)),
  add column if not exists dependent_slot_limit_months smallint not null default 6
    constraint school_settings_dependent_slot_limit_months_check check (dependent_slot_limit_months in (1, 3, 6, 12));
grant update (dependent_slot_wait_days, dependent_slot_limit_months) on app.school_settings to authenticated;

-- 2. Requests: one pending per holder, no more "one per lock" ----------------------------------------
alter table app.dependent_slot_requests drop constraint if exists dependent_slot_requests_one_per_lock;
drop index if exists app.dependent_slot_requests_pending_key;
create unique index if not exists dependent_slot_requests_holder_pending_key on app.dependent_slot_requests (holder_member_id) where status = 'pending';
create index if not exists dependent_slot_requests_holder_approved_idx on app.dependent_slot_requests (holder_member_id, decided_at desc) where status = 'approved';
