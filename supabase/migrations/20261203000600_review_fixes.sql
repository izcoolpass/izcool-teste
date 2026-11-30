-- =============================================================================================
-- Opus review of D149-D153 (applied migrations are never edited; this file replaces what changed)
--
--   1. Win-back push (D150) uses the same rule as the counter (src/modules/counter/domain/verdict.ts): the last
--      approved use is at least p_winback_days x 24 h old. It looks back 3 extra days, so a missed daily cron run
--      still reaches those members, and it tells each member once per absence (not again until a new use). The
--      3-day bound also keeps the scan off the store's whole history and prunes old partitions.
--   2. NPS (D152) is no longer tied to the person while the card exists: nps_responses loses member_id, and the
--      answer cuts the link to the notice in the same update (a CHECK keeps answered rows unlinked). Times are
--      coarsened (asked: day, answered: hour) so they do not match the notice to the minute. The "1 question per
--      store in 30 days" rule moves to app.nps_asks: one row per (account, store), the last time asked, no score.
--   3. request_nps can never block a use at the counter: a missing store name falls back, and any error inside
--      the trigger is swallowed with a warning (the question is a nicety; the use is the record).
-- =============================================================================================

-- 1. Win-back push ---------------------------------------------------------------------------------
-- Same contract as in 20261203000300, except reconquista: the last approved use at the store is between
-- p_winback_days and p_winback_days + 3 days old, and this offer was not pushed to the member since that use.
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
           where n.account_id = c.account_id and n.is_push and n.created_at > now() - interval '7 days') < v_cap;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 2. NPS without the person ---------------------------------------------------------------------------
create table if not exists app.nps_asks (
  account_id uuid not null references app.accounts (id) on delete cascade,
  partner_id uuid not null references app.partners (id) on delete cascade,
  asked_at   timestamptz not null default now(),
  primary key (account_id, partner_id)
);
create index if not exists nps_asks_partner_idx on app.nps_asks (partner_id);
alter table app.nps_asks enable row level security;
revoke all on app.nps_asks from public, anon, authenticated;

insert into app.nps_asks (account_id, partner_id, asked_at)
select n.account_id, r.partner_id, max(n.created_at)
  from app.nps_responses r join app.notifications n on n.id = r.notification_id
 group by n.account_id, r.partner_id
on conflict (account_id, partner_id) do update set asked_at = greatest(app.nps_asks.asked_at, excluded.asked_at);

update app.nps_responses
   set notification_id = case when score is null then notification_id end,
       created_at = date_trunc('day', created_at),
       answered_at = date_trunc('hour', answered_at);
drop index if exists app.nps_responses_member_idx;
alter table app.nps_responses drop column if exists member_id;
alter table app.nps_responses drop constraint if exists nps_responses_unlinked_answer;
alter table app.nps_responses add constraint nps_responses_unlinked_answer check (score is null or notification_id is null);

create or replace function app_private.request_nps()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_account uuid;
  v_store text;
  v_notification uuid;
begin
  begin
    select m.account_id into v_account from app.members m where m.id = new.member_id;
    if v_account is null then
      return null;
    end if;
    perform pg_advisory_xact_lock(hashtext('nps:' || v_account::text || ':' || new.partner_id::text));
    if exists (select 1 from app.nps_asks a
                where a.account_id = v_account and a.partner_id = new.partner_id and a.asked_at > now() - interval '30 days') then
      return null;
    end if;
    select p.trade_name into v_store from app.partners p where p.id = new.partner_id;
    insert into app.notifications (account_id, school_id, kind, title, body, deep_link)
    values (v_account, new.school_id, 'nps_request', 'Você indicaria ' || left(coalesce(v_store, 'esta loja'), 90) || '?',
            'Toque numa nota de 0 a 10. Leva um segundo.', '/carteirinha/notificacoes')
    returning id into v_notification;
    insert into app.nps_responses (notification_id, partner_id, school_id, created_at)
    values (v_notification, new.partner_id, new.school_id, date_trunc('day', now()));
    insert into app.nps_asks (account_id, partner_id, asked_at) values (v_account, new.partner_id, now())
    on conflict (account_id, partner_id) do update set asked_at = excluded.asked_at;
  exception when others then
    -- The use is already approved at the counter: a failed question must not roll it back.
    raise warning 'request_nps skipped: %', sqlstate;
  end;
  return null;
end;
$$;
revoke execute on function app_private.request_nps() from public, anon, authenticated;

-- status: 'ok' | 'not_found' (not the caller's, not an nps_request, or unknown) | 'answered' (the row was already
-- answered and unlinked: said without telling the score).
create or replace function app.answer_nps(p_notification_id uuid, p_score integer)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_response uuid;
begin
  if not app.current_account_is_active() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_score is null or p_score not between 0 and 10 then
    raise exception 'invalid score' using errcode = '22023';
  end if;
  perform 1 from app.notifications n
   where n.id = p_notification_id and n.account_id = (select auth.uid()) and n.kind = 'nps_request'
     for update;
  if not found then
    return 'not_found';
  end if;
  select r.id into v_response from app.nps_responses r where r.notification_id = p_notification_id for update;
  if v_response is null then
    return 'answered';
  end if;
  update app.nps_responses set score = p_score, answered_at = date_trunc('hour', now()), notification_id = null where id = v_response;
  update app.notifications set read_at = coalesce(read_at, now()) where id = p_notification_id;
  return 'ok';
end;
$$;
revoke execute on function app.answer_nps(uuid, integer) from public, anon;
grant execute on function app.answer_nps(uuid, integer) to authenticated;
