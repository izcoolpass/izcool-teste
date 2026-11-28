-- =============================================================================================
-- D139 · Balcão do balconista: a link per store + a personal access code per attendant.
--
--   * app.counter_links          one ACTIVE random link `/balcao/<code>` per store (the code is not the
--                                secret, so it is kept readable: the owner copies it any time).
--   * app.partner_staff          gains the personal access code, kept only as HMAC(store ‖ code).
--   * app.counter_devices        a browser released on a link (cookie token kept only as an HMAC).
--   * app.counter_device_staff   which attendants released themselves on which device.
--
-- Writes by the OWNER (create/rotate the link, set a code, switch a device off) run as the owner's own
-- session under RLS and column grants. Enrolling a device and bumping `last_used_at` happen on the
-- privileged connection (the person at the counter has no session). Nothing is granted to anon.
-- Sessions never read `access_code_digest` nor `token_digest` (column grants).
-- =============================================================================================

-- 1. The link ----------------------------------------------------------------------------------
create table if not exists app.counter_links (
  id         uuid primary key default gen_random_uuid(),
  partner_id uuid not null references app.partners (id) on delete restrict,
  code       text not null unique check (code ~ '^[a-km-np-z2-9]{10}$'),
  created_by uuid references app.accounts (id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint counter_links_id_partner_key unique (id, partner_id)
);
-- One active link per store; a rotation revokes the old one and inserts the new one in ONE transaction.
create unique index if not exists counter_links_active_key on app.counter_links (partner_id) where revoked_at is null;
create index if not exists counter_links_partner_idx on app.counter_links (partner_id);
create index if not exists counter_links_created_by_idx on app.counter_links (created_by) where created_by is not null;

-- 2. The attendant's personal code --------------------------------------------------------------
alter table app.partner_staff add column if not exists access_code_digest text;
alter table app.partner_staff add column if not exists access_code_set_at timestamptz;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'partner_staff_access_code_shape') then
    alter table app.partner_staff add constraint partner_staff_access_code_shape check (
      (access_code_digest is null or access_code_digest ~ '^[0-9a-f]{64}$')
      and ((access_code_digest is null) = (access_code_set_at is null))
    );
  end if;
end $$;
create unique index if not exists partner_staff_access_code_key on app.partner_staff (partner_id, access_code_digest) where access_code_digest is not null;

-- 3. Devices ------------------------------------------------------------------------------------
create table if not exists app.counter_devices (
  id           uuid primary key default gen_random_uuid(),
  partner_id   uuid not null references app.partners (id) on delete restrict,
  link_id      uuid not null,
  token_digest text not null unique check (token_digest ~ '^[0-9a-f]{64}$'),
  -- A short summary of the browser, like "Chrome · Android". Never the raw user agent.
  label        text check (length(label) <= 80),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  revoked_at   timestamptz,
  foreign key (link_id, partner_id) references app.counter_links (id, partner_id) on delete restrict,
  constraint counter_devices_id_partner_key unique (id, partner_id)
);
create index if not exists counter_devices_partner_idx on app.counter_devices (partner_id);
create index if not exists counter_devices_link_idx on app.counter_devices (link_id, partner_id);

create table if not exists app.counter_device_staff (
  device_id   uuid not null,
  staff_id    uuid not null,
  partner_id  uuid not null,
  enrolled_at timestamptz not null default now(),
  revoked_at  timestamptz,
  primary key (device_id, staff_id),
  foreign key (device_id, partner_id) references app.counter_devices (id, partner_id) on delete cascade,
  foreign key (staff_id, partner_id) references app.partner_staff (id, partner_id) on delete restrict
);
create index if not exists counter_device_staff_staff_idx on app.counter_device_staff (staff_id, partner_id);
create index if not exists counter_device_staff_partner_idx on app.counter_device_staff (partner_id);

-- 4. RLS and grants -----------------------------------------------------------------------------
alter table app.counter_links enable row level security;
alter table app.counter_devices enable row level security;
alter table app.counter_device_staff enable row level security;
revoke all on app.counter_links, app.counter_devices, app.counter_device_staff from public, anon, authenticated;

select app_private.reset_policies('counter_links');
select app_private.reset_policies('counter_devices');
select app_private.reset_policies('counter_device_staff');

-- The owner reads the links, devices and enrolments of the own store. `token_digest` stays unreadable.
grant select on app.counter_links to authenticated;
grant insert (partner_id, code, created_by), update (revoked_at) on app.counter_links to authenticated;
grant select (id, partner_id, link_id, label, created_at, last_used_at, revoked_at) on app.counter_devices to authenticated;
grant update (revoked_at) on app.counter_devices to authenticated;
grant select on app.counter_device_staff to authenticated;
grant update (revoked_at) on app.counter_device_staff to authenticated;

create policy counter_links_read on app.counter_links for select to authenticated
  using (partner_id in (select app.owned_partner_ids()));
create policy counter_links_insert on app.counter_links for insert to authenticated
  with check (partner_id in (select app.owned_partner_ids()) and created_by = (select auth.uid()) and revoked_at is null);
-- A revoked link is final: the new row has to be non-null, and an owner cannot bring one back.
create policy counter_links_revoke on app.counter_links for update to authenticated
  using (partner_id in (select app.owned_partner_ids()) and revoked_at is null)
  with check (partner_id in (select app.owned_partner_ids()) and revoked_at is not null);

create policy counter_devices_read on app.counter_devices for select to authenticated
  using (partner_id in (select app.owned_partner_ids()));
create policy counter_devices_revoke on app.counter_devices for update to authenticated
  using (partner_id in (select app.owned_partner_ids()) and revoked_at is null)
  with check (partner_id in (select app.owned_partner_ids()) and revoked_at is not null);

create policy counter_device_staff_read on app.counter_device_staff for select to authenticated
  using (partner_id in (select app.owned_partner_ids()));
create policy counter_device_staff_revoke on app.counter_device_staff for update to authenticated
  using (partner_id in (select app.owned_partner_ids()) and revoked_at is null)
  with check (partner_id in (select app.owned_partner_ids()) and revoked_at is not null);

-- The personal code: shown date is readable, the digest never; the owner writes both (like the PIN).
grant select (access_code_set_at) on app.partner_staff to authenticated;
grant update (access_code_digest, access_code_set_at) on app.partner_staff to authenticated;
