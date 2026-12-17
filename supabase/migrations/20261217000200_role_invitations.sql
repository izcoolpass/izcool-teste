-- =============================================================================================
-- D175 · Role invitations: a person with an ACTIVE account who is named administrator (network),
-- coordination or RH (school) or owner (store) gets an invitation first. The role row in
-- app.role_assignments is written only when the person accepts it, signed in, at /convites.
--
--   * app.role_invitations: who, which role and scope, who invited, the status and the deadline.
--     "Expired" is a pending row with expires_at <= now(); there is no separate state.
--   * At most one pending invitation per account, role and scope (partial unique index).
--   * RLS on, nobody writes: every change goes through the privileged connection, after the use
--     case checked the actor. A session reads its own invitations and the super admin reads all.
--   * ON DELETE CASCADE on the account (the invitation goes with the login); the scope rows are
--     RESTRICT, like role_assignments. No new function: nothing for lock_down_functions().
-- =============================================================================================
create table if not exists app.role_invitations (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references app.accounts (id) on delete cascade,
  role        app.app_role not null check (role in ('network_admin', 'school_admin', 'partner_owner')),
  network_id  uuid references app.networks (id) on delete restrict,
  school_id   uuid references app.schools (id) on delete restrict,
  partner_id  uuid references app.partners (id) on delete restrict,
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'revoked')),
  expires_at  timestamptz not null default now() + interval '7 days',
  invited_by  uuid references app.accounts (id) on delete set null,
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  -- Exactly the scope the role needs, as in role_assignments.
  constraint role_invitations_scope_check check (
    case role
      when 'network_admin' then network_id is not null and school_id is null and partner_id is null
      when 'school_admin'  then school_id is not null and network_id is null and partner_id is null
      when 'partner_owner' then partner_id is not null and network_id is null and school_id is null
      else false
    end
  ),
  constraint role_invitations_decision check ((status = 'pending') = (decided_at is null))
);
create unique index if not exists role_invitations_pending_key on app.role_invitations
  (account_id, role, coalesce(network_id, school_id, partner_id)) where status = 'pending';
create index if not exists role_invitations_account_idx on app.role_invitations (account_id);
create index if not exists role_invitations_network_idx on app.role_invitations (network_id) where network_id is not null;
create index if not exists role_invitations_school_idx on app.role_invitations (school_id) where school_id is not null;
create index if not exists role_invitations_partner_idx on app.role_invitations (partner_id) where partner_id is not null;
create index if not exists role_invitations_invited_by_idx on app.role_invitations (invited_by) where invited_by is not null;

alter table app.role_invitations enable row level security;
revoke all on app.role_invitations from public, anon, authenticated;
grant select on app.role_invitations to authenticated;
select app_private.reset_policies('role_invitations');
create policy role_invitations_read on app.role_invitations for select to authenticated
  using (account_id = (select auth.uid()) or (select app.is_super_admin()));
