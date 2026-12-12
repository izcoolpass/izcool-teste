-- =============================================================================================
-- D159 · Balcão por loja: ONE activation code per store, held by the store owner.
--
--   * app.counter_store_codes   one row per store: HMAC(store ‖ code) of the current activation code. The owner
--                               generates or regenerates it (shown once); regenerating signs out every device.
--                               No policy, no grant: only the privileged connection reads or writes it (the owner
--                               role is re-checked in the same transaction).
--   * app.counter_devices.store_enrolled_at   when the device was released FOR THE STORE with that code. A device
--                               without it (released by the old per-attendant code, D139) is "not enrolled" for
--                               the new counter and must type the store code once.
--
-- ADDITIVE ONLY: the previously deployed app still reads partner_staff.access_code_* and counter_device_staff
-- against this same database. Those stay untouched (to drop in a later migration once no build uses them).
-- No new SQL function.
-- =============================================================================================

-- 1. The store's activation code ------------------------------------------------------------------
create table if not exists app.counter_store_codes (
  partner_id  uuid primary key references app.partners (id) on delete restrict,
  code_digest text not null check (code_digest ~ '^[0-9a-f]{64}$'),
  set_by      uuid references app.accounts (id) on delete set null,
  set_at      timestamptz not null default now()
);
create index if not exists counter_store_codes_set_by_idx on app.counter_store_codes (set_by) where set_by is not null;

alter table app.counter_store_codes enable row level security;
revoke all on app.counter_store_codes from public, anon, authenticated;
select app_private.reset_policies('counter_store_codes');

-- 2. A device released for the store -------------------------------------------------------------
alter table app.counter_devices add column if not exists store_enrolled_at timestamptz;
-- The owner's device list may show it; the token digest stays unreadable (column grants of 20261128000100).
grant select (store_enrolled_at) on app.counter_devices to authenticated;
