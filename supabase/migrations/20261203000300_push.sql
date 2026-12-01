-- =============================================================================================
-- D150 · Web Push with the weekly cap
--
--   * app.push_subscriptions: one row per browser/device of an account. The account FK is ON DELETE
--     CASCADE ON PURPOSE: the erasure of an account (D148) must take its devices away with it.
--     RLS is on and the session has NO table access at all; it writes through two definer functions
--     (same pattern as app.mark_notifications_read): app.save_push_subscription and
--     app.remove_push_subscription, whose guard is "the caller is an active account" and which only
--     ever touch rows of auth.uid(). The sender reads them on the privileged connection.
--   * app.benefits.announced_at: set once, by the BEFORE trigger below, when an offer becomes live
--     (active + approved) and its type pushes on publish: relampago, evento, estoque_limitado,
--     primeira_visita, and horario_morto only when notify_members is true. In the SAME statement the
--     trigger queues the 'offer_published' notifications (is_push = true, sent_at null) with ONE
--     insert-select, so it cannot be forgotten by a new caller. It is a BEFORE trigger named after
--     benefits_enforce_rules so the moderator guard there never sees announced_at change.
--   * Weekly cap (PRD 6.3), GLOBAL per account across all stores: an account that already has
--     school_settings.weekly_push_cap is_push notifications created in the last 7 days gets NO row
--     for the new offer (it still shows in the catalog). Announcements of one school queue on an
--     advisory lock, so two offers published together cannot both slip under the cap.
--   * app_private.queue_automatic_offer_pushes(): run daily by cron (the app calls it on the
--     privileged connection). aniversario: on the 1st day of the member's birth month (school time
--     zone). reconquista: members whose last approved use at that store was exactly winback_days
--     days ago. Same eligibility, prefs and cap; running twice the same school day adds nothing.
--   * Commercial settings: the school edits its own weekly push cap (0 to 7), so weekly_push_cap
--     leaves the super-admin-only tuple of app_private.school_settings_guard. The other commercial
--     fields keep their guard.
--   * New session-callable functions (to be added to the lock_down_functions allowlist and to
--     tests/integration/db-privileges.test.ts):
--       app.save_push_subscription(text,text,text,text)
--       app.remove_push_subscription(text)
--     The app_private functions are never callable by sessions.
-- =============================================================================================

-- 1. Subscriptions ---------------------------------------------------------------------------------
create table if not exists app.push_subscriptions (
  id              uuid primary key default gen_random_uuid(),
  -- CASCADE: erasing an account (D148) deletes its devices too.
  account_id      uuid not null references app.accounts (id) on delete cascade,
  endpoint        text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh          text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth_secret     text not null check (auth_secret ~ '^[A-Za-z0-9_-]{16,32}$'),
  user_agent      text check (char_length(user_agent) <= 200),
  created_at      timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count   integer not null default 0 check (failure_count >= 0)
);
create index if not exists push_subscriptions_account_idx on app.push_subscriptions (account_id);

alter table app.push_subscriptions enable row level security;
revoke all on app.push_subscriptions from public, anon, authenticated;
select app_private.reset_policies('push_subscriptions');  -- no policy: no session ever reads or writes the table

-- The sender claims what is due: keep that scan on a tiny partial index.
create index if not exists notifications_push_due_idx on app.notifications (created_at) where is_push and sent_at is null;

-- 2. Session functions ------------------------------------------------------------------------------
-- Saves (or moves to the caller, when this browser was last used by someone else) one device. At most 10 per account.
create or replace function app.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_account uuid := (select auth.uid());
begin
  if not app.current_account_is_active() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into app.push_subscriptions (account_id, endpoint, p256dh, auth_secret, user_agent)
  values (v_account, p_endpoint, p_p256dh, p_auth, nullif(left(coalesce(p_user_agent, ''), 200), ''))
  on conflict (endpoint) do update
     set account_id = excluded.account_id, p256dh = excluded.p256dh, auth_secret = excluded.auth_secret,
         user_agent = excluded.user_agent, failure_count = 0, created_at = now();
  delete from app.push_subscriptions s
   where s.account_id = v_account
     and s.id in (select o.id from app.push_subscriptions o where o.account_id = v_account order by o.created_at desc, o.id offset 10);
end;
$$;

-- Removes one device of the caller; false when it was not the caller's (or not there).
create or replace function app.remove_push_subscription(p_endpoint text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not app.current_account_is_active() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from app.push_subscriptions where account_id = (select auth.uid()) and endpoint = p_endpoint;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

-- 3. The offer push --------------------------------------------------------------------------------
alter table app.benefits add column if not exists announced_at timestamptz;
-- Offers already live before this migration were never "published" now: do not announce them on the next edit.
update app.benefits set announced_at = now() where announced_at is null and status = 'active' and approval_status = 'approved';

-- Queues ONE 'offer_published' notification per eligible account of the school; returns how many rows it wrote.
--   eligible: an active card (a dependent counts when approved and follows its holder's kind, D144) with an active
--   account that did not turn promotions off, audience fits, not over the weekly cap, not already told today.
--   p_offer_type narrows it: primeira_visita = cards with no approved use at the store; aniversario = birth month is
--   this month and today is the 1st (school time zone); reconquista = last approved use was p_winback_days days ago.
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
begin
  select coalesce(st.weekly_push_cap, 2), s.time_zone into v_cap, v_tz
    from app.schools s left join app.school_settings st on st.school_id = s.id where s.id = p_school_id;
  if v_cap is null or v_cap <= 0 then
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

  insert into app.notifications (account_id, school_id, kind, title, body, deep_link, is_push)
  select c.account_id, p_school_id, 'offer_published', left(v_store || ': ' || p_title, 120), v_body, v_link, true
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
            group by r.member_id
           having (max(r.created_at) at time zone v_tz)::date = v_today - p_winback_days))
     and (p_offer_type <> 'reconquista' or p_winback_days is not null)
     and not exists (select 1 from app.notifications d
                      where d.account_id = c.account_id and d.kind = 'offer_published' and d.deep_link = v_link and d.created_at >= v_day_start)
     and (select count(*) from app.notifications n
           where n.account_id = c.account_id and n.is_push and n.created_at > now() - interval '7 days') < v_cap;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The first time an offer is live: stamp it and queue the push in the same statement.
create or replace function app_private.benefits_announce()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.announced_at is not null or new.status <> 'active' or new.approval_status <> 'approved' then
    return new;
  end if;
  if new.ends_at is not null and new.ends_at <= now() then
    return new;
  end if;
  if not (new.offer_type in ('relampago', 'evento', 'estoque_limitado', 'primeira_visita')
          or (new.offer_type = 'horario_morto' and coalesce(new.notify_members, false))) then
    return new;
  end if;
  -- A store or partnership that is not active yet stays unannounced: the next edit after it is active announces.
  if not exists (select 1 from app.partnerships ps join app.partners p on p.id = ps.partner_id
                  where ps.id = new.partnership_id and ps.status = 'active' and p.status = 'active') then
    return new;
  end if;
  new.announced_at := now();
  perform app_private.queue_offer_push(new.school_id, new.partner_id, new.id, new.offer_type, new.audience, new.title, null);
  return new;
end;
$$;
drop trigger if exists benefits_publish_announce on app.benefits;
create trigger benefits_publish_announce before insert or update on app.benefits
  for each row when (new.announced_at is null and new.status = 'active' and new.approval_status = 'approved')
  execute function app_private.benefits_announce();

-- 4. The automatic types (daily) -------------------------------------------------------------------
create or replace function app_private.queue_automatic_offer_pushes()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  b record;
  v_total integer := 0;
begin
  for b in
    select bn.id, bn.school_id, bn.partner_id, bn.offer_type, bn.audience, bn.title, bn.winback_days
      from app.benefits bn
      join app.partnerships ps on ps.id = bn.partnership_id and ps.status = 'active'
      join app.partners p on p.id = bn.partner_id and p.status = 'active'
     where bn.offer_type in ('aniversario', 'reconquista') and bn.status = 'active' and bn.approval_status = 'approved'
       and (bn.starts_at is null or bn.starts_at <= now()) and (bn.ends_at is null or bn.ends_at > now())
  loop
    v_total := v_total + app_private.queue_offer_push(b.school_id, b.partner_id, b.id, b.offer_type, b.audience, b.title, b.winback_days);
  end loop;
  return v_total;
end;
$$;

-- 5. The school edits its own weekly push cap (0 to 7) --------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'app.school_settings'::regclass and conname = 'school_settings_weekly_push_cap_max') then
    alter table app.school_settings add constraint school_settings_weekly_push_cap_max check (weekly_push_cap <= 7);
  end if;
end $$;

create or replace function app_private.school_settings_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not app.is_super_admin() and (
       new.free_dependents, new.paid_slots, new.dependent_billing_cycle, new.promo_approval_mode, new.monthly_promo_cap, new.dependents_enabled
     ) is distinct from (
       old.free_dependents, old.paid_slots, old.dependent_billing_cycle, old.promo_approval_mode, old.monthly_promo_cap, old.dependents_enabled
     ) then
    raise exception 'commercial settings are managed by the platform' using errcode = '42501';
  end if;
  if new.logo_path is not null and split_part(new.logo_path, '/', 1) <> new.school_id::text then
    raise exception 'logo must live in the school folder' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- 6. EXECUTE grants (explicit: a new function is executable by PUBLIC until revoked) ---------------------
revoke execute on function app_private.queue_offer_push(uuid, uuid, uuid, app.offer_type, app.benefit_audience, text, integer) from public, anon, authenticated;
revoke execute on function app_private.benefits_announce() from public, anon, authenticated;
revoke execute on function app_private.queue_automatic_offer_pushes() from public, anon, authenticated;
revoke execute on function app.save_push_subscription(text, text, text, text) from public, anon;
revoke execute on function app.remove_push_subscription(text) from public, anon;
grant execute on function app.save_push_subscription(text, text, text, text) to authenticated;
grant execute on function app.remove_push_subscription(text) to authenticated;
