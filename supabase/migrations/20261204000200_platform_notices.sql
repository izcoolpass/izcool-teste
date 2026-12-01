-- =============================================================================================
-- D155 · Super admin notices, push controls and delivery counters
--
--   * app.notification_sends: one row per send (campaign) with its counters. Counters are aggregates
--     and never point at a person; the notifications carry send_id so "read in inbox" stays countable.
--   * app.platform_push_settings: single row with the global pause switches and the platform maximum
--     of the weekly cap. 'system' can never be paused.
--   * school_settings.push_cap_locked: the super admin can freeze a school's weekly cap.
--   * The weekly cap counts is_push rows of the last 7 days EXCLUDING 'system_notice'.
--   * Session-callable (added to lock_down_functions and tests/integration/db-privileges.test.ts):
--       app.platform_notice_audience(jsonb)
--       app.send_platform_notice(text,text,text,text,jsonb)
--       app.send_school_notice(uuid,text,text,text,boolean)   (replaces the 4-argument version)
--       app.set_platform_push_settings(boolean,text[],smallint)
--       app.set_school_push_cap(uuid,smallint,boolean)
--     Everything in app_private stays unreachable by sessions.
-- =============================================================================================

-- 1. Sends --------------------------------------------------------------------------------------------
create table if not exists app.notification_sends (
  id               uuid primary key default gen_random_uuid(),
  source           text not null check (source in ('system', 'platform_notice', 'school_notice', 'offer', 'birthday', 'winback')),
  -- RESTRICT like every school reference; the others lose their pointer, the counters stay.
  school_id        uuid references app.schools (id) on delete restrict,
  partner_id       uuid references app.partners (id) on delete set null,
  benefit_id       uuid references app.benefits (id) on delete set null,
  created_by       uuid references app.accounts (id) on delete set null,
  title            text not null check (char_length(title) between 1 and 160),
  audience         jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  recipients       integer not null default 0 check (recipients >= 0),
  push_queued      integer not null default 0 check (push_queued >= 0),
  skipped_cap      integer not null default 0 check (skipped_cap >= 0),
  devices_targeted integer not null default 0 check (devices_targeted >= 0),
  delivered        integer not null default 0 check (delivered >= 0),
  failed           integer not null default 0 check (failed >= 0),
  removed          integer not null default 0 check (removed >= 0),
  displayed        integer not null default 0 check (displayed >= 0),
  clicked          integer not null default 0 check (clicked >= 0)
);
create index if not exists notification_sends_school_idx on app.notification_sends (school_id) where school_id is not null;
create index if not exists notification_sends_partner_idx on app.notification_sends (partner_id) where partner_id is not null;
create index if not exists notification_sends_benefit_idx on app.notification_sends (benefit_id) where benefit_id is not null;
create index if not exists notification_sends_created_by_idx on app.notification_sends (created_by) where created_by is not null;
create index if not exists notification_sends_created_idx on app.notification_sends (created_at desc);

-- No policy and no grant: only privileged code and the definer functions below read or write it.
alter table app.notification_sends enable row level security;
revoke all on app.notification_sends from public, anon, authenticated;
select app_private.reset_policies('notification_sends');

alter table app.notifications add column if not exists send_id uuid references app.notification_sends (id) on delete set null;
create index if not exists notifications_send_idx on app.notifications (send_id) where send_id is not null;

alter table app.school_notices add column if not exists with_push boolean not null default false;
alter table app.school_notices add column if not exists send_id uuid references app.notification_sends (id) on delete set null;
create index if not exists school_notices_send_idx on app.school_notices (send_id) where send_id is not null;

-- 2. Platform push settings ---------------------------------------------------------------------------
create table if not exists app.platform_push_settings (
  id             boolean primary key default true check (id),
  paused_all     boolean not null default false,
  paused_sources text[] not null default '{}'
    check (paused_sources <@ array['offer', 'birthday', 'winback', 'school_notice', 'platform_notice']::text[]),
  max_weekly_cap smallint not null default 7 check (max_weekly_cap between 0 and 7),
  updated_by     uuid references app.accounts (id) on delete set null,
  updated_at     timestamptz not null default now()
);
create index if not exists platform_push_settings_updated_by_idx on app.platform_push_settings (updated_by) where updated_by is not null;
insert into app.platform_push_settings (id) values (true) on conflict (id) do nothing;
alter table app.platform_push_settings enable row level security;
revoke all on app.platform_push_settings from public, anon, authenticated;
select app_private.reset_policies('platform_push_settings');

-- 'system' can never be paused: the CHECK above refuses it in the list, and it is cut here for paused_all.
create or replace function app_private.push_paused(p_source text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_source is distinct from 'system' and exists (
    select 1 from app.platform_push_settings s where s.paused_all or p_source = any (s.paused_sources));
$$;

-- A school's cap, never above the platform maximum.
create or replace function app_private.effective_push_cap(p_school_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select least(coalesce((select st.weekly_push_cap from app.school_settings st where st.school_id = p_school_id), 2),
               (select s.max_weekly_cap from app.platform_push_settings s))::integer;
$$;

-- True when this send's source is paused right now (the sender skips such rows at claim time; 'system' never).
create or replace function app_private.send_is_paused(p_send_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select app_private.push_paused(s.source) from app.notification_sends s where s.id = p_send_id), false);
$$;

-- 3. School cap lock ---------------------------------------------------------------------------------
alter table app.school_settings add column if not exists push_cap_locked boolean not null default false;

-- Copy of 20261203000300 plus: only the super admin changes the lock, a locked cap, or raises the cap above the platform maximum.
-- Compared against OLD so a lowered platform maximum never blocks unrelated edits of a school that stays above it.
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
         old.push_cap_locked or new.weekly_push_cap > (select s.max_weekly_cap from app.platform_push_settings s)) then
      raise exception 'weekly push cap is locked or above the platform maximum' using errcode = '42501';
    end if;
  end if;
  if new.logo_path is not null and split_part(new.logo_path, '/', 1) <> new.school_id::text then
    raise exception 'logo must live in the school folder' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- 4. Offer push (copy of 20261203000600) ---------------------------------------------------------------
-- Changes only: cap = effective_push_cap, the cap count skips 'system_notice', nothing is queued while the type is paused,
-- and one notification_sends row per call is stamped on every notification it writes (deleted again when nobody got one).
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
           where n.account_id = c.account_id and n.is_push and n.kind <> 'system_notice' and n.created_at > now() - interval '7 days') < v_cap;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    delete from app.notification_sends where id = v_send;
  else
    update app.notification_sends set recipients = v_count, push_queued = v_count where id = v_send;
  end if;
  return v_count;
end;
$$;
-- queue_automatic_offer_pushes (20261203000300) only calls queue_offer_push: unchanged.

-- 5. Recipients of a platform notice ------------------------------------------------------------------------
-- p_audience = {"scope": "all"|"schools"|"network"|"partner"|"account", "ids": [uuid], "roles": [text]}.
-- Distinct ACTIVE accounts. Members come from notice_recipients (so guardians of open minor wards and holders of minor
-- dependents ride along, as in D145); staff from active role_assignments. Never a super_admin.
create or replace function app_private.staff_and_member_recipients(p_audience jsonb)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_scope text := p_audience ->> 'scope';
  v_ids uuid[] := coalesce(array(select jsonb_array_elements_text(coalesce(p_audience -> 'ids', '[]'::jsonb))::uuid), '{}');
  v_roles text[] := coalesce(array(select jsonb_array_elements_text(coalesce(p_audience -> 'roles', '[]'::jsonb))), '{}');
  v_every boolean;
begin
  if jsonb_typeof(p_audience) is distinct from 'object'
     or v_scope is null or v_scope not in ('all', 'schools', 'network', 'partner', 'account')
     or not v_roles <@ array['student', 'employee', 'dependent', 'school_admin', 'school_staff', 'network_admin', 'partner_owner']::text[]
     or (v_scope <> 'all' and cardinality(v_ids) = 0) then
    raise exception 'invalid audience' using errcode = '22023';
  end if;
  v_every := cardinality(v_roles) = 0;

  if v_scope = 'account' then
    return query select a.id from app.accounts a where a.id = any (v_ids) and a.status = 'active';
    return;
  end if;

  return query
  with sch as (
    select s.id from app.schools s
     where case v_scope when 'all' then true when 'schools' then s.id = any (v_ids) when 'network' then s.network_id = any (v_ids) else false end
  ), aud as (
    select v.aud from (values ('students', 'student'), ('employees', 'employee'), ('dependents', 'dependent')) v (aud, role)
     where not v_every and v.role = any (v_roles)
    union all
    select 'all' where v_every
  ), people as (
    select r as account_id from sch cross join aud cross join lateral app_private.notice_recipients(sch.id, aud.aud) r
    union
    select ra.account_id from app.role_assignments ra
     where ra.status = 'active' and (v_every or ra.role::text = any (v_roles)) and (
           (ra.role in ('school_admin', 'school_staff') and ra.school_id in (select id from sch))
        or (ra.role = 'network_admin' and ((v_scope = 'all') or (v_scope = 'network' and ra.network_id = any (v_ids))))
        or (ra.role = 'partner_owner' and (
              v_scope = 'all'
           or (v_scope = 'partner' and ra.partner_id = any (v_ids))
           or (v_scope in ('schools', 'network') and ra.partner_id in (
                 select ps.partner_id from app.partnerships ps where ps.status = 'active' and ps.school_id in (select id from sch))))))
  )
  select distinct a.id from people p join app.accounts a on a.id = p.account_id and a.status = 'active';
end;
$$;

-- 6. Super admin functions ---------------------------------------------------------------------------
create or replace function app.platform_notice_audience(p_audience jsonb)
returns table (accounts integer, devices integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.current_account_is_active() or not app.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  with r as materialized (select x as account_id from app_private.staff_and_member_recipients(p_audience) x)
  select (select count(*)::integer from r),
         (select count(*)::integer from app.push_subscriptions s where s.account_id in (select r.account_id from r));
end;
$$;

-- status: 'ok' | 'empty'. p_kind 'system' = always pushed, no cap, no preference, no pause, outside the cap;
-- 'notice' = a Comunicado: pushed only when not paused, the account kept school_notices on, and its weekly count < platform max.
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
             where n.account_id = r.x and n.is_push and n.kind <> 'system_notice' and n.created_at > now() - interval '7 days') < v_max as under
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

-- The school notice, now with an optional push. 3 notices per school in 7 days (D145) and at most 1 of them with push.
-- status: 'ok' | 'cap' | 'push_cap' | 'empty'. 'push_cap' writes nothing. Push goes to accounts that kept school_notices on and
-- are under the school's effective cap; the others get the notice in the inbox only. A paused type sends no push and does
-- not use up the school's push notice of the week (with_push stays false).
drop function if exists app.send_school_notice(uuid, text, text, text);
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
             where n.account_id = q.r and n.is_push and n.kind <> 'system_notice' and n.created_at > now() - interval '7 days') < v_cap as under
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

create or replace function app.set_platform_push_settings(p_paused_all boolean, p_paused_sources text[], p_max_weekly_cap smallint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after jsonb;
begin
  if not app.current_account_is_active() or not app.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_paused_all is null or p_paused_sources is null or p_max_weekly_cap is null then
    raise exception 'invalid settings' using errcode = '22023';
  end if;
  select jsonb_build_object('paused_all', s.paused_all, 'paused_sources', s.paused_sources, 'max_weekly_cap', s.max_weekly_cap)
    into v_before from app.platform_push_settings s;
  -- The CHECK constraints refuse 'system' in the list and a cap outside 0..7 (23514).
  update app.platform_push_settings
     set paused_all = p_paused_all, paused_sources = p_paused_sources, max_weekly_cap = p_max_weekly_cap,
         updated_by = (select auth.uid()), updated_at = now()
   where id;
  v_after := jsonb_build_object('paused_all', p_paused_all, 'paused_sources', p_paused_sources, 'max_weekly_cap', p_max_weekly_cap);
  perform app.write_audit('platform_push_settings.changed', 'platform_push_settings', null, null, null, v_before, v_after, null);
end;
$$;

create or replace function app.set_school_push_cap(p_school_id uuid, p_cap smallint, p_locked boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
begin
  if not app.current_account_is_active() or not app.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_school_id is null or p_cap is null or p_cap not between 0 and 7 or p_locked is null then
    raise exception 'invalid cap' using errcode = '22023';
  end if;
  select jsonb_build_object('weekly_push_cap', st.weekly_push_cap, 'push_cap_locked', st.push_cap_locked)
    into v_before from app.school_settings st where st.school_id = p_school_id;
  if v_before is null then
    raise exception 'school not found' using errcode = '22023';
  end if;
  update app.school_settings set weekly_push_cap = p_cap, push_cap_locked = p_locked, updated_at = now() where school_id = p_school_id;
  perform app.write_audit('school_push_cap.changed', 'school', p_school_id, p_school_id, null, v_before,
    jsonb_build_object('weekly_push_cap', p_cap, 'push_cap_locked', p_locked), null);
end;
$$;

-- 7. Delivery accounting (privileged: the sender and the signal route; never a session) ------------------------
-- The arrays line up with p_send_ids and carry ONE entry per send (the caller sums per send first: an UPDATE ... FROM
-- applies a single match per row). It ADDS to the counters, so replaying the same report would double count.
create or replace function app_private.record_send_delivery(p_send_ids uuid[], p_targeted integer[], p_delivered integer[], p_failed integer[], p_removed integer[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if cardinality(p_send_ids) is distinct from cardinality(p_targeted) or cardinality(p_send_ids) is distinct from cardinality(p_delivered)
     or cardinality(p_send_ids) is distinct from cardinality(p_failed) or cardinality(p_send_ids) is distinct from cardinality(p_removed) then
    raise exception 'delivery arrays must have the same length' using errcode = '22023';
  end if;
  update app.notification_sends s
     set devices_targeted = s.devices_targeted + u.targeted, delivered = s.delivered + u.delivered,
         failed = s.failed + u.failed, removed = s.removed + u.removed
    from unnest(p_send_ids, p_targeted, p_delivered, p_failed, p_removed) as u (id, targeted, delivered, failed, removed)
   where s.id = u.id;
end;
$$;

-- One tap from the service worker: counted per send, never tied to a person. An unknown id is a silent no-op.
create or replace function app_private.record_send_signal(p_send_id uuid, p_signal text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_signal is null or p_signal not in ('displayed', 'clicked') then
    raise exception 'invalid signal' using errcode = '22023';
  end if;
  update app.notification_sends s
     set displayed = s.displayed + (p_signal = 'displayed')::int, clicked = s.clicked + (p_signal = 'clicked')::int
   where s.id = p_send_id;
end;
$$;

-- 8. Lock-down: the 20261203000500 allowlist, minus the old send_school_notice, plus the new session functions ----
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
    'app.set_school_push_cap(uuid,smallint,boolean)'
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
