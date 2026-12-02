-- =============================================================================================
-- D157 · Support mode (impersonation), read only
--
--   * app.impersonation_sessions: one row per "see as this person" window (30 minutes, fixed).
--     At most one open row per admin. No policy and no grant: only the definer functions below touch it.
--   * Session-callable (added to lock_down_functions and tests/integration/db-privileges.test.ts), all
--     guarded by app.is_super_admin() and always acting on the CALLER's own row:
--       app.impersonation_start(uuid,text,uuid,text)
--       app.impersonation_check(uuid,uuid,text)
--       app.impersonation_end(uuid,text)
--   * Audit rows are written in the admin's name: impersonation.start (with the reason),
--     impersonation.view (one per page) and impersonation.end (ended, expired, replaced, invalid).
-- =============================================================================================

create table if not exists app.impersonation_sessions (
  id                uuid primary key default gen_random_uuid(),
  admin_account_id  uuid not null references app.accounts (id) on delete restrict,
  admin_session_id  uuid not null,
  target_account_id uuid not null references app.accounts (id) on delete restrict,
  profile_key       text not null check (char_length(profile_key) between 3 and 80),
  reason            text not null check (char_length(reason) between 10 and 500),
  started_at        timestamptz not null default now(),
  expires_at        timestamptz not null,
  ended_at          timestamptz,
  end_reason        text check (end_reason in ('ended', 'expired', 'replaced', 'invalid')),
  check (admin_account_id <> target_account_id),
  check (expires_at = started_at + interval '30 minutes'),
  check ((ended_at is null) = (end_reason is null))
);
create index if not exists impersonation_sessions_admin_idx on app.impersonation_sessions (admin_account_id, started_at desc);
create index if not exists impersonation_sessions_target_idx on app.impersonation_sessions (target_account_id);
create unique index if not exists impersonation_sessions_one_open_idx on app.impersonation_sessions (admin_account_id) where ended_at is null;

alter table app.impersonation_sessions enable row level security;
revoke all on app.impersonation_sessions from public, anon, authenticated;
select app_private.reset_policies('impersonation_sessions');

-- Start: ends the caller's open window ('replaced') and opens a new one. Returns the new id.
create or replace function app.impersonation_start(p_target uuid, p_profile_key text, p_session_id uuid, p_reason text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_admin uuid := (select auth.uid());
  v_old record;
  v_id uuid;
  v_expires timestamptz;
begin
  if v_admin is null or not app.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_target = v_admin or not exists (select 1 from app.accounts a where a.id = p_target and a.status = 'active')
     or exists (select 1 from app.role_assignments ra where ra.account_id = p_target and ra.role = 'super_admin' and ra.status = 'active') then
    raise exception 'target not available' using errcode = '42501';
  end if;
  if p_session_id is null or char_length(coalesce(p_reason, '')) not between 10 and 500 then
    raise exception 'invalid input' using errcode = '22023';
  end if;

  for v_old in
    update app.impersonation_sessions set ended_at = now(), end_reason = 'replaced'
     where admin_account_id = v_admin and ended_at is null
    returning id, target_account_id
  loop
    perform app.write_audit('impersonation.end', 'account', v_old.target_account_id, null, null, null,
      jsonb_build_object('end_reason', 'replaced'), null);
  end loop;

  v_expires := now() + interval '30 minutes';
  insert into app.impersonation_sessions (admin_account_id, admin_session_id, target_account_id, profile_key, reason, started_at, expires_at)
  values (v_admin, p_session_id, p_target, p_profile_key, p_reason, now(), v_expires)
  returning id into v_id;

  perform app.write_audit('impersonation.start', 'account', p_target, null, null, null,
    jsonb_build_object('profile_key', p_profile_key, 'expires_at', v_expires), p_reason);
  return v_id;
end;
$$;

-- Check: called once per request while impersonating. Returns the live window (and audits the page),
-- or nothing when it is not the caller's, not this admin session, ended, expired or the target changed.
create or replace function app.impersonation_check(p_id uuid, p_session_id uuid, p_path text)
returns table (target_account_id uuid, profile_key text, expires_at timestamptz, reason text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_admin uuid := (select auth.uid());
  v_row app.impersonation_sessions%rowtype;
begin
  if v_admin is null or not app.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_row from app.impersonation_sessions s
   where s.id = p_id and s.admin_account_id = v_admin and s.admin_session_id = p_session_id and s.ended_at is null
   for update;
  if not found then return; end if;

  if v_row.expires_at <= now() then
    update app.impersonation_sessions s set ended_at = now(), end_reason = 'expired' where s.id = v_row.id;
    perform app.write_audit('impersonation.end', 'account', v_row.target_account_id, null, null, null, jsonb_build_object('end_reason', 'expired'), null);
    return;
  end if;
  if not exists (select 1 from app.accounts a where a.id = v_row.target_account_id and a.status = 'active') then
    update app.impersonation_sessions s set ended_at = now(), end_reason = 'invalid' where s.id = v_row.id;
    perform app.write_audit('impersonation.end', 'account', v_row.target_account_id, null, null, null, jsonb_build_object('end_reason', 'invalid'), null);
    return;
  end if;

  perform app.write_audit('impersonation.view', 'account', v_row.target_account_id, null, null, null,
    jsonb_build_object('path', left(coalesce(p_path, ''), 200)), null);
  return query select v_row.target_account_id, v_row.profile_key, v_row.expires_at, v_row.reason;
end;
$$;

-- End: the caller's open row only; idempotent (nothing to end is not an error). Returns the target, or null when nothing was open.
create or replace function app.impersonation_end(p_id uuid, p_reason text default 'ended')
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_admin uuid := (select auth.uid());
  v_target uuid;
  v_why text := case when p_reason in ('ended', 'invalid') then p_reason else 'ended' end;
begin
  if v_admin is null or not app.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update app.impersonation_sessions s set ended_at = now(), end_reason = v_why
   where s.id = p_id and s.admin_account_id = v_admin and s.ended_at is null
  returning s.target_account_id into v_target;
  if v_target is not null then
    perform app.write_audit('impersonation.end', 'account', v_target, null, null, null, jsonb_build_object('end_reason', v_why), null);
  end if;
  return v_target;
end;
$$;

-- Lock-down: the 20261204000200 allowlist plus the three D157 functions ---------------------------------
create or replace function app_private.lock_down_functions()
returns void
language plpgsql
set search_path = ''
as $$
declare
  f record;
  allowed constant text[] := array[
    -- RLS helpers (called from policies as the session role)
    'app.current_account_is_active()', 'app.has_role(app.app_role)', 'app.is_super_admin()',
    'app.managed_school_ids()', 'app.administered_school_ids()', 'app.readable_school_ids()',
    'app.administered_network_ids()', 'app.owned_partner_ids()', 'app.my_member_ids()',
    'app.member_school_ids()', 'app.my_household_member_ids()', 'app.visible_partner_ids()',
    'app.catalog_partnership_ids()',
    -- Generated column app.accounts.email_canonical (evaluated as the writing role, D114)
    'app.canonical_email(text)',
    -- Session use cases
    'app.is_valid_cpf(text)', 'app.write_audit(text,text,uuid,uuid,uuid,jsonb,jsonb,text)',
    'app.mark_notifications_read(uuid[])', 'app.set_partner_status(uuid,app.partner_status,text)',
    'app.my_session_context(uuid)', 'app.issue_activation_codes(uuid,app.member_kind,text,boolean,text[])',
    'app.network_school_staff(uuid)',
    'app.network_unit_counts(timestamp with time zone,timestamp with time zone)',
    'app.network_partner_usage(timestamp with time zone)',
    'app.member_edit_history(uuid)',
    'app.my_guarded_member_ids()', 'app.member_guardians(uuid)',
    -- D145
    'app.school_notice_audience(uuid,text)',
    -- D150, D152
    'app.save_push_subscription(text,text,text,text)', 'app.remove_push_subscription(text)',
    'app.answer_nps(uuid,integer)',
    -- D155
    'app.send_school_notice(uuid,text,text,text,boolean)', 'app.platform_notice_audience(jsonb)',
    'app.send_platform_notice(text,text,text,text,jsonb)', 'app.set_platform_push_settings(boolean,text[],smallint)',
    'app.set_school_push_cap(uuid,smallint,boolean)',
    -- D157
    'app.set_partner_offline_counter(uuid,boolean)',
    'app.impersonation_start(uuid,text,uuid,text)', 'app.impersonation_check(uuid,uuid,text)', 'app.impersonation_end(uuid,text)'
  ];
begin
  for f in
    select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args,
           format('%s.%s(%s)', n.nspname, p.proname,
             (select string_agg(format_type(t, null), ',') from unnest(p.proargtypes) t)) as signature
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('app', 'app_private') and p.prokind = 'f'
  loop
    execute format('revoke execute on function %I.%I(%s) from public, anon, authenticated', f.nspname, f.proname, f.args);
    if f.signature = any (allowed) then
      execute format('grant execute on function %I.%I(%s) to authenticated', f.nspname, f.proname, f.args);
    end if;
  end loop;
end;
$$;

select app_private.lock_down_functions();
