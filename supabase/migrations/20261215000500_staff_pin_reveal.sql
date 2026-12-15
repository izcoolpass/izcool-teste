-- D169 · "Mostrar PIN": the store owner can read an attendant's PIN again.
--
-- The PIN keeps its digest (what the counter compares) and gains a copy sealed by the app with AES-256-GCM
-- (PII_KEYS, outside the database). Sessions can write the sealed copy but never read the column: the only
-- way out is app.reveal_staff_pin, which checks the owner and records who saw whose PIN, never the PIN.
-- PINs set before this migration have no sealed copy: they must be changed once before they can be shown.
alter table app.partner_staff add column if not exists pin_ciphertext text;
grant insert (pin_ciphertext), update (pin_ciphertext) on app.partner_staff to authenticated;

-- A writer that does not know the column (the version deployed before this one) must not leave an old PIN on show.
create or replace function app_private.partner_staff_pin_copy()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.pin_digest is distinct from old.pin_digest and new.pin_ciphertext is not distinct from old.pin_ciphertext then
    new.pin_ciphertext := null;
  end if;
  return new;
end;
$$;
drop trigger if exists partner_staff_pin_copy on app.partner_staff;
create trigger partner_staff_pin_copy before update of pin_digest on app.partner_staff
  for each row execute function app_private.partner_staff_pin_copy();

-- No row: not an attendant of a store this account owns. A row with null: the PIN has no sealed copy yet.
create or replace function app.reveal_staff_pin(p_partner_id uuid, p_staff_id uuid)
returns table (pin_ciphertext text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sealed text;
  v_name text;
begin
  select s.pin_ciphertext, s.display_name::text into v_sealed, v_name
    from app.partner_staff s
   where s.id = p_staff_id and s.partner_id = p_partner_id and s.partner_id in (select app.owned_partner_ids());
  if not found then
    return;
  end if;
  if v_sealed is not null then
    perform app.write_audit('partner.staff_pin_reveal', 'partner_staff', p_staff_id, null, p_partner_id, null, jsonb_build_object('display_name', v_name), null);
  end if;
  return query select v_sealed;
end;
$$;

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
    'app.impersonation_start(uuid,text,uuid,text)', 'app.impersonation_check(uuid,uuid,text)', 'app.impersonation_end(uuid,text)',
    -- D169
    'app.reveal_staff_pin(uuid,uuid)'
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
