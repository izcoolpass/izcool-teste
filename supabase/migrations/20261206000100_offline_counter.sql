-- =============================================================================================
-- D156 · Offline counter mode (database part)
--
--   * partners.offline_counter_enabled (default false): only the super admin changes it, through
--     app.set_partner_offline_counter(uuid, boolean) (audited 'partner.offline_counter_changed').
--   * app.offline_sync_receipts: one row per pending offline use ever synced, keyed by (partner_id, client_id), so a
--     replayed batch never duplicates. No policy, no grant: only the privileged connection reads or writes it.
--   * redemptions: a refused offline use is stored as status 'offline_invalidated' WITH its deny_reason, and an offline
--     approved use has no photo check (the offline device cannot show one): both CHECKs are recreated for that.
--   * notification_sends.source accepts 'offline'. 'offline' is never pausable (like 'system') and the weekly push cap
--     ignores kind 'offline_invalidated' (like 'system_notice'): it is operational. The three functions that count the
--     cap are recreated from their 20261204000200 bodies, changing only that count.
--   * app_private.notify_offline_refused(...): inbox + push to the active partner owners of the store and the active
--     school admins of the card's school, with its own send row. Privileged only.
--   * Session-callable (lock_down_functions + tests/integration/db-privileges.test.ts): app.set_partner_offline_counter(uuid,boolean).
-- =============================================================================================

-- 1. Store flag ---------------------------------------------------------------------------------------------
-- No column grant for authenticated: an owner cannot turn it on for their own store.
alter table app.partners add column if not exists offline_counter_enabled boolean not null default false;

create or replace function app.set_partner_offline_counter(p_partner_id uuid, p_enabled boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_before boolean;
begin
  if not app.current_account_is_active() or not app.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_partner_id is null or p_enabled is null then
    raise exception 'invalid offline counter change' using errcode = '22023';
  end if;
  select p.offline_counter_enabled into v_before from app.partners p where p.id = p_partner_id for update;
  if v_before is null then
    raise exception 'partner not found' using errcode = '22023';
  end if;
  update app.partners set offline_counter_enabled = p_enabled where id = p_partner_id;
  perform app.write_audit('partner.offline_counter_changed', 'partner', p_partner_id, null, p_partner_id,
    jsonb_build_object('offline_counter_enabled', v_before), jsonb_build_object('offline_counter_enabled', p_enabled), null);
end;
$$;

-- 2. Receipts -----------------------------------------------------------------------------------------------
create table if not exists app.offline_sync_receipts (
  partner_id     uuid not null references app.partners (id) on delete restrict,
  client_id      uuid not null,
  -- No FK: redemptions is partitioned (id, created_at); an unknown code leaves no redemption at all.
  redemption_id  uuid,
  result         text not null check (result in ('approved', 'refused')),
  reason         text,
  created_at     timestamptz not null default now(),
  primary key (partner_id, client_id)
);
create index if not exists offline_sync_receipts_created_idx on app.offline_sync_receipts (created_at);
alter table app.offline_sync_receipts enable row level security;
revoke all on app.offline_sync_receipts from public, anon, authenticated;
select app_private.reset_policies('offline_sync_receipts');

-- 3. Redemptions: offline rows ---------------------------------------------------------------------------------
alter table app.redemptions drop constraint if exists redemptions_deny_reason;
alter table app.redemptions add constraint redemptions_deny_reason check ((status in ('denied', 'offline_invalidated')) = (deny_reason is not null));
alter table app.redemptions drop constraint if exists redemptions_photo_confirmed;
alter table app.redemptions add constraint redemptions_photo_confirmed check (status not in ('approved', 'cancelled') or photo_confirmed or offline_validated);

-- 4. Pushes: 'offline' is a send source that is never paused -----------------------------------------------------
alter table app.notification_sends drop constraint if exists notification_sends_source_check;
alter table app.notification_sends add constraint notification_sends_source_check
  check (source in ('system', 'platform_notice', 'school_notice', 'offer', 'birthday', 'winback', 'offline'));

-- Used by send_is_paused, the claim and the pause sweep: 'system' and 'offline' can never be paused.
create or replace function app_private.push_paused(p_source text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_source not in ('system', 'offline') and exists (
    select 1 from app.platform_push_settings s where s.paused_all or p_source = any (s.paused_sources));
$$;

-- 5. The weekly cap ignores 'offline_invalidated' (copies of 20261204000200, only the count changed) ---------------------
create or replace function app_private.queue_offer_push(
  p_school_id uuid, p_partner_id uuid, p_benefit_id uuid, p_offer_type app.offer_type, p_audience app.benefit_audience, p_title text, p_winback_days integer
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cap integer;
  v_tz text;
  v_today date;
  v_day_start timestamptz;
  v_store text;
  v_body text;
  v_link text := '/carteirinha/beneficios?oferta=' || p_benefit_id::text;
  v_count integer;
  v_source text := case p_offer_type when 'aniversario' then 'birthday' when 'reconquista' then 'winback' else 'offer' end;
  v_send uuid;
begin
  if app_private.push_paused(v_source) then
    return 0;
  end if;
  select s.time_zone into v_tz from app.schools s where s.id = p_school_id;
  v_cap := app_private.effective_push_cap(p_school_id);
  if v_tz is null or v_cap is null or v_cap <= 0 then
    return 0;
  end if;
  select p.trade_name into v_store from app.partners p where p.id = p_partner_id;
  if v_store is null then
    return 0;
  end if;
  v_today := (now() at time zone v_tz)::date;
  v_day_start := date_trunc('day', now() at time zone v_tz) at time zone v_tz;
  v_body := case p_offer_type
    when 'relampago' then 'Oferta relâmpago, por tempo limitado. Veja no catálogo.'
    when 'evento' then 'Oferta de evento. Veja no catálogo.'
    when 'estoque_limitado' then 'Oferta com estoque limitado. Veja no catálogo.'
    when 'primeira_visita' then 'Oferta para a sua primeira visita. Veja no catálogo.'
    when 'horario_morto' then 'Oferta em horário especial. Veja no catálogo.'
    when 'aniversario' then 'Neste mês de aniversário, a loja tem uma oferta para você.'
    when 'reconquista' then 'Faz um tempo que você não passa por lá. Há uma oferta esperando.'
    else 'Há uma oferta nova no catálogo.'
  end;
  -- Two offers of one school published together queue here, so neither can slip under the cap.
  perform pg_advisory_xact_lock(hashtext('offer_push:' || p_school_id::text));

  insert into app.notification_sends (source, school_id, partner_id, benefit_id, title)
  values (v_source, p_school_id, p_partner_id, p_benefit_id, left(v_store || ': ' || p_title, 160))
  returning id into v_send;

  insert into app.notifications (account_id, school_id, kind, title, body, deep_link, is_push, send_id)
  select c.account_id, p_school_id, 'offer_published', left(v_store || ': ' || p_title, 120), v_body, v_link, true, v_send
    from (
      select m.id as member_id, m.account_id, m.birth_date,
             case when m.kind = 'dependent'
                  then (select h.kind from app.dependent_links l join app.members h on h.id = l.holder_member_id
                         where l.member_id = m.id and l.status = 'approved')
                  else m.kind end as audience_kind
        from app.members m
        join app.accounts a on a.id = m.account_id
       where m.school_id = p_school_id and m.status = 'active' and (m.valid_until is null or m.valid_until >= v_today)
         and a.status = 'active' and coalesce(a.notification_prefs ->> 'promotions', 'true') = 'true'
    ) c
   where case p_audience
           when 'todos' then c.audience_kind is not null
           when 'alunos' then c.audience_kind = 'student'
           when 'funcionarios' then c.audience_kind = 'employee'
           else false
         end
     and (p_offer_type <> 'primeira_visita' or not exists (
           select 1 from app.redemptions r where r.partner_id = p_partner_id and r.member_id = c.member_id and r.status = 'approved'))
     and (p_offer_type <> 'aniversario' or (extract(day from v_today) = 1 and extract(month from c.birth_date) = extract(month from v_today)))
     and (p_offer_type <> 'reconquista' or p_winback_days is null or c.member_id in (
           select r.member_id from app.redemptions r
            where r.partner_id = p_partner_id and r.school_id = p_school_id and r.status = 'approved' and r.member_id is not null
              and r.created_at >= now() - make_interval(days => p_winback_days + 3)
            group by r.member_id
           having max(r.created_at) <= now() - make_interval(days => p_winback_days)))
     and (p_offer_type <> 'reconquista' or p_winback_days is not null)
     and not exists (select 1 from app.notifications d
                      where d.account_id = c.account_id and d.kind = 'offer_published' and d.deep_link = v_link
                        and d.created_at >= case when p_offer_type = 'reconquista'
                                                 then (select max(r.created_at) from app.redemptions r
                                                        where r.partner_id = p_partner_id and r.member_id = c.member_id and r.status = 'approved'
                                                          and r.created_at >= now() - make_interval(days => p_winback_days + 3))
                                                 else v_day_start end)
     and (select count(*) from app.notifications n
           where n.account_id = c.account_id and n.is_push and n.kind not in ('system_notice', 'offline_invalidated') and n.created_at > now() - interval '7 days') < v_cap;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    delete from app.notification_sends where id = v_send;
  else
    update app.notification_sends set recipients = v_count, push_queued = v_count where id = v_send;
  end if;
  return v_count;
end;
$$;

create or replace function app.send_platform_notice(p_kind text, p_title text, p_body text, p_link text, p_audience jsonb)
returns table (status text, recipients integer, push_queued integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_system boolean := p_kind = 'system';
  v_kind app.notification_kind;
  v_source text;
  v_paused boolean;
  v_max integer;
  v_send uuid;
  v_total integer;
  v_push integer;
  v_skipped integer;
begin
  if not app.current_account_is_active() or not app.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('system', 'notice')
     or coalesce(char_length(p_title), 0) not between 2 and 120 or coalesce(char_length(p_body), 0) not between 2 and 500
     or (p_link is not null and p_link !~ '^/([A-Za-z0-9_\-?=&.][A-Za-z0-9/_\-?=&.]{0,199})?$') then
    raise exception 'invalid notice' using errcode = '22023';
  end if;
  v_kind := case when v_system then 'system_notice' else 'platform_notice' end;
  v_source := case when v_system then 'system' else 'platform_notice' end;
  v_paused := app_private.push_paused(v_source);
  select s.max_weekly_cap into v_max from app.platform_push_settings s;
  -- Two simultaneous sends queue here, so neither can slip under the weekly cap.
  perform pg_advisory_xact_lock(hashtext('platform_notice'));

  insert into app.notification_sends (source, created_by, title, audience)
  values (v_source, (select auth.uid()), p_title, p_audience) returning id into v_send;

  with calc as materialized (
    select r.x as account_id,
           (not v_paused and coalesce(a.notification_prefs ->> 'school_notices', 'true') <> 'false') as eligible,
           (select count(*) from app.notifications n
             where n.account_id = r.x and n.is_push and n.kind not in ('system_notice', 'offline_invalidated') and n.created_at > now() - interval '7 days') < v_max as under
      from (select distinct x from app_private.staff_and_member_recipients(p_audience) x) r
      join app.accounts a on a.id = r.x
  ), ins as (
    insert into app.notifications (account_id, school_id, kind, title, body, deep_link, is_push, send_id)
    select c.account_id, null, v_kind, p_title, p_body, coalesce(p_link, '/avisos'), v_system or (c.eligible and c.under), v_send
      from calc c
    returning is_push
  )
  select (select count(*) from ins), (select count(*) from ins where is_push),
         (select count(*) from calc where not v_system and eligible and not under)
    into v_total, v_push, v_skipped;

  if v_total = 0 then
    delete from app.notification_sends where id = v_send;
    return query select 'empty'::text, 0, 0;
    return;
  end if;
  update app.notification_sends set recipients = v_total, push_queued = v_push, skipped_cap = v_skipped where id = v_send;
  perform app.write_audit('platform_notice.sent', 'notification_send', v_send, null, null, null,
    jsonb_build_object('send_id', v_send, 'kind', p_kind, 'audience', p_audience, 'recipients', v_total, 'push_queued', v_push), null);
  return query select 'ok'::text, v_total, v_push;
end;
$$;

create or replace function app.send_school_notice(p_school_id uuid, p_title text, p_body text, p_audience text, p_push boolean)
returns table (status text, recipients integer, push_queued integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_send uuid;
  v_total integer;
  v_push integer;
  v_skipped integer;
  v_cap integer;
  v_do_push boolean;
begin
  if not app.current_account_is_active() or p_school_id is null or not app_private.is_school_admin_of(p_school_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if coalesce(char_length(p_title), 0) not between 2 and 120 or coalesce(char_length(p_body), 0) not between 2 and 500 or p_audience is null or p_audience not in ('all', 'students', 'employees', 'dependents') then
    raise exception 'invalid notice' using errcode = '22023';
  end if;
  -- Two simultaneous sends of one school queue here, so the caps cannot be beaten by a race.
  perform pg_advisory_xact_lock(hashtext('school_notice:' || p_school_id::text));
  if (select count(*) from app.school_notices n where n.school_id = p_school_id and n.created_at > now() - interval '7 days') >= 3 then
    return query select 'cap'::text, 0, 0;
    return;
  end if;
  v_do_push := coalesce(p_push, false) and not app_private.push_paused('school_notice');
  if v_do_push and exists (select 1 from app.school_notices n where n.school_id = p_school_id and n.with_push and n.created_at > now() - interval '7 days') then
    return query select 'push_cap'::text, 0, 0;
    return;
  end if;
  v_cap := app_private.effective_push_cap(p_school_id);

  insert into app.notification_sends (source, school_id, created_by, title, audience)
  values ('school_notice', p_school_id, (select auth.uid()), p_title, jsonb_build_object('audience', p_audience, 'push', v_do_push))
  returning id into v_send;

  with calc as materialized (
    select q.r as account_id,
           (v_do_push and coalesce(a.notification_prefs ->> 'school_notices', 'true') <> 'false') as eligible,
           (select count(*) from app.notifications n
             where n.account_id = q.r and n.is_push and n.kind not in ('system_notice', 'offline_invalidated') and n.created_at > now() - interval '7 days') < v_cap as under
      from (select distinct r from app_private.notice_recipients(p_school_id, p_audience) r) q
      join app.accounts a on a.id = q.r
  ), ins as (
    insert into app.notifications (account_id, school_id, kind, title, body, deep_link, is_push, send_id)
    select c.account_id, p_school_id, 'school_notice', p_title, p_body, case when c.eligible and c.under then '/avisos' end, c.eligible and c.under, v_send
      from calc c
    returning is_push
  )
  select (select count(*) from ins), (select count(*) from ins where is_push), (select count(*) from calc where eligible and not under)
    into v_total, v_push, v_skipped;

  if v_total = 0 then
    delete from app.notification_sends where id = v_send;
    return query select 'empty'::text, 0, 0;
    return;
  end if;
  update app.notification_sends set recipients = v_total, push_queued = v_push, skipped_cap = v_skipped where id = v_send;
  insert into app.school_notices (school_id, created_by, title, audience, recipient_count, with_push, send_id)
  values (p_school_id, (select auth.uid()), p_title, p_audience, v_total, v_do_push, v_send) returning id into v_id;
  perform app.write_audit('school_notice.sent', 'school', p_school_id, p_school_id, null, null,
    jsonb_build_object('notice_id', v_id, 'audience', p_audience, 'recipients', v_total, 'with_push', v_do_push, 'push_queued', v_push), null);
  return query select 'ok'::text, v_total, v_push;
end;
$$;

-- 6. The notification of a refused offline use -----------------------------------------------------------------------
-- The body carries the card code and the reason only: never a name or a CPF. Returns how many accounts got it.
create or replace function app_private.notify_offline_refused(p_partner_id uuid, p_school_id uuid, p_member_code text, p_reason text)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_send uuid;
  v_count integer;
  v_body text := left('Uso offline recusado: carteirinha ' || p_member_code || ', ' || p_reason, 500);
begin
  insert into app.notification_sends (source, school_id, partner_id, title)
  values ('offline', p_school_id, p_partner_id, 'Uso offline recusado') returning id into v_send;

  insert into app.notifications (account_id, school_id, kind, title, body, deep_link, is_push, send_id)
  select r.account_id, null, 'offline_invalidated', 'Uso offline recusado', v_body, '/avisos', true, v_send
    from (
      select distinct ra.account_id
        from app.role_assignments ra
        join app.accounts a on a.id = ra.account_id and a.status = 'active'
       where ra.status = 'active'
         and ((ra.role = 'partner_owner' and ra.partner_id = p_partner_id) or (ra.role = 'school_admin' and ra.school_id = p_school_id))
    ) r;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    delete from app.notification_sends where id = v_send;
  else
    update app.notification_sends set recipients = v_count, push_queued = v_count where id = v_send;
  end if;
  return v_count;
end;
$$;

-- 7. Lock-down: the 20261204000200 allowlist plus the new session function -----------------------------------------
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
    -- D156
    'app.set_partner_offline_counter(uuid,boolean)'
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
