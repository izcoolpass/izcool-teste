-- =============================================================================================
-- D167 · "Quem pode usar" as a set of groups: students, employees, and the dependents of each.
--
--   * app.benefits.audiences: any non-empty combination. It replaces `audience` (todos / alunos /
--     funcionarios), where dependents always followed their holder (D144).
--   * The old column stays, kept in step by a trigger, while a version that reads it may still run.
--     It leaves in a later migration.
--   * Every existing offer keeps exactly the people it had: dependents follow their holder.
--   * The same functions as before, reading the new column: the review rule (a change sends an approved
--     offer back where approval is manual), the push of a new offer and the automatic pushes.
--     `queue_offer_push` receives the groups: the announcement runs before the row exists.
-- =============================================================================================
alter table app.benefits add column if not exists audiences text[];

-- The backfill is not an edit: no review, no announcement, no updated_at.
alter table app.benefits disable trigger user;
update app.benefits set audiences = case audience
    when 'alunos' then array['alunos', 'dependentes_alunos']
    when 'funcionarios' then array['funcionarios', 'dependentes_funcionarios']
    else array['alunos', 'funcionarios', 'dependentes_alunos', 'dependentes_funcionarios'] end
 where audiences is null;
alter table app.benefits enable trigger user;

alter table app.benefits alter column audiences set not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'app.benefits'::regclass and conname = 'benefits_audiences_valid') then
    alter table app.benefits add constraint benefits_audiences_valid check (
      cardinality(audiences) between 1 and 4 and audiences <@ array['alunos', 'funcionarios', 'dependentes_alunos', 'dependentes_funcionarios']);
  end if;
end $$;
grant insert (audiences), update (audiences) on app.benefits to authenticated;

-- Whoever writes one column gets the other. Named to run before the review rule (triggers run by name).
create or replace function app_private.benefits_audience_sync()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' and new.audiences is null) or (tg_op = 'UPDATE' and new.audiences is not distinct from old.audiences and new.audience is distinct from old.audience) then
    new.audiences := case new.audience
      when 'alunos' then array['alunos', 'dependentes_alunos']
      when 'funcionarios' then array['funcionarios', 'dependentes_funcionarios']
      else array['alunos', 'funcionarios', 'dependentes_alunos', 'dependentes_funcionarios'] end;
  elsif tg_op = 'INSERT' or new.audiences is distinct from old.audiences then
    new.audience := case
      when not new.audiences && array['funcionarios', 'dependentes_funcionarios'] then 'alunos'::app.benefit_audience
      when not new.audiences && array['alunos', 'dependentes_alunos'] then 'funcionarios'::app.benefit_audience
      else 'todos'::app.benefit_audience end;
  end if;
  return new;
end;
$$;
drop trigger if exists benefits_audience_sync on app.benefits;
create trigger benefits_audience_sync before insert or update on app.benefits for each row execute function app_private.benefits_audience_sync();

-- Copy of the newest version; only the audience column changed.
create or replace function app_private.benefits_enforce_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_mode app.promo_approval_mode;
  v_cap smallint;
  v_tz text;
  v_count int;
  v_by_partner boolean;
  v_content_changed boolean;
begin
  v_by_partner := v_actor is not null and new.partner_id in (select app.owned_partner_ids());
  select st.promo_approval_mode, st.monthly_promo_cap, s.time_zone into v_mode, v_cap, v_tz
    from app.schools s join app.school_settings st on st.school_id = s.id where s.id = new.school_id;

  -- The fixed rules of each type apply to every session write (the privileged server is trusted).
  if v_actor is not null and v_by_partner then
    if new.offer_type = 'aniversario' and (new.limit_rule <> 'per_year' or new.limit_qty <> 1 or new.limit_scope <> 'member') then
      raise exception 'a birthday offer is once a year per person' using errcode = 'P0001', hint = 'offer_limit_fixed';
    end if;
    if new.offer_type = 'primeira_visita' and (new.limit_rule <> 'once_ever' or new.limit_qty <> 1 or new.limit_scope <> 'member') then
      raise exception 'a first-visit offer is once per person' using errcode = 'P0001', hint = 'offer_limit_fixed';
    end if;
    if new.offer_type = 'relampago' then
      if new.ends_at - new.starts_at > interval '14 days' then
        raise exception 'a flash offer lasts at most 14 days' using errcode = 'P0001', hint = 'flash_too_long';
      end if;
      if (tg_op = 'INSERT' or new.ends_at is distinct from old.ends_at) and new.ends_at <= now() then
        raise exception 'a flash offer cannot already be over' using errcode = 'P0001', hint = 'flash_in_past';
      end if;
    end if;
    if new.offer_type = 'evento' then
      if new.ends_at - new.starts_at > interval '31 days' then
        raise exception 'an event lasts at most 31 days' using errcode = 'P0001', hint = 'event_too_long';
      end if;
      if (tg_op = 'INSERT' or new.ends_at is distinct from old.ends_at) and new.ends_at <= now() then
        raise exception 'an event cannot already be over' using errcode = 'P0001', hint = 'event_in_past';
      end if;
    end if;
  end if;

  if v_by_partner then
    if tg_op = 'INSERT' then
      new.approval_status := case when v_mode = 'manual' then 'pending'::app.review_status else 'approved'::app.review_status end;
      new.created_by := v_actor;
      new.redemptions_count := 0;
      new.review_note := null; new.reviewed_by := null; new.reviewed_at := null;
    else
      if new.approval_status is distinct from old.approval_status
         or new.review_note is distinct from old.review_note
         or new.reviewed_by is distinct from old.reviewed_by
         or new.reviewed_at is distinct from old.reviewed_at then
        raise exception 'partners cannot change approval' using errcode = '42501';
      end if;
      if new.redemptions_count is distinct from old.redemptions_count then
        raise exception 'redemptions_count is maintained by the counter' using errcode = '42501';
      end if;
      -- D70/D99: the monthly promotion cap is counted when a benefit is created, so its type is fixed;
      -- turning a permanent benefit into a promotion would dodge the cap. Create a new one instead.
      if new.offer_type is distinct from old.offer_type then
        raise exception 'offer type cannot change after creation' using errcode = 'P0001', hint = 'offer_type_fixed';
      end if;
      v_content_changed := (
        new.title, new.description, new.terms, new.offer_type, new.discount_type, new.discount_value, new.audiences,
        new.limit_rule, new.limit_qty, new.limit_scope, new.cooldown_hours, new.valid_weekdays, new.valid_from_time, new.valid_to_time,
        new.starts_at, new.ends_at, new.max_redemptions,
        new.winback_days, new.progressive_every, new.progressive_discount_value, new.notify_members
      ) is distinct from (
        old.title, old.description, old.terms, old.offer_type, old.discount_type, old.discount_value, old.audiences,
        old.limit_rule, old.limit_qty, old.limit_scope, old.cooldown_hours, old.valid_weekdays, old.valid_from_time, old.valid_to_time,
        old.starts_at, old.ends_at, old.max_redemptions,
        old.winback_days, old.progressive_every, old.progressive_discount_value, old.notify_members
      );
      -- Manual mode: an approved offer goes back to review when its terms change. Either mode: a
      -- refused offer must be reviewed again after an edit.
      if v_content_changed and ((v_mode = 'manual' and old.approval_status = 'approved') or old.approval_status = 'rejected') then
        new.approval_status := 'pending';
        new.review_note := null; new.reviewed_by := null; new.reviewed_at := null;
      end if;
    end if;
  elsif v_actor is not null and tg_op = 'UPDATE' then
    -- A moderator changes the decision and nothing else.
    if (to_jsonb(new) - 'approval_status' - 'review_note' - 'reviewed_by' - 'reviewed_at' - 'updated_at')
       is distinct from (to_jsonb(old) - 'approval_status' - 'review_note' - 'reviewed_by' - 'reviewed_at' - 'updated_at') then
      raise exception 'moderators may only change approval_status' using errcode = '42501';
    end if;
    if new.reviewed_by is distinct from old.reviewed_by or new.reviewed_at is distinct from old.reviewed_at then
      raise exception 'the reviewer is recorded by the database' using errcode = '42501';
    end if;
    if new.approval_status is distinct from old.approval_status then
      if new.approval_status = 'rejected' and (new.review_note is null or char_length(btrim(new.review_note)) < 3) then
        raise exception 'a refusal needs a reason' using errcode = 'P0001', hint = 'review_note_required';
      end if;
      if new.approval_status <> 'rejected' then
        new.review_note := null;
      end if;
      new.reviewed_by := v_actor;
      new.reviewed_at := now();
    elsif new.review_note is distinct from old.review_note then
      raise exception 'the note belongs to a decision' using errcode = 'P0001', hint = 'review_note_without_decision';
    end if;
  end if;

  if tg_op = 'INSERT' and new.offer_type <> 'permanente' and v_cap is not null then
    perform 1 from app.partnerships where id = new.partnership_id for update;
    select count(*) into v_count from app.benefits b
     where b.partnership_id = new.partnership_id and b.offer_type <> 'permanente'
       and date_trunc('month', b.created_at at time zone v_tz) = date_trunc('month', now() at time zone v_tz);
    if v_count >= v_cap then
      raise exception 'monthly promotion cap reached (%)', v_cap using errcode = 'P0001', hint = 'monthly_promo_cap';
    end if;
  end if;
  return new;
end;
$$;

-- Copy of the newest version; the groups replace the old audience.
create or replace function app_private.queue_offer_push(
  p_school_id uuid, p_partner_id uuid, p_benefit_id uuid, p_offer_type app.offer_type, p_audiences text[], p_title text, p_winback_days integer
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
                  then (select case h.kind when 'student' then 'dependentes_alunos' when 'employee' then 'dependentes_funcionarios' end
                          from app.dependent_links l join app.members h on h.id = l.holder_member_id
                         where l.member_id = m.id and l.status = 'approved')
                  when m.kind = 'employee' then 'funcionarios'
                  else 'alunos' end as audience_group
        from app.members m
        join app.accounts a on a.id = m.account_id
       where m.school_id = p_school_id and m.status = 'active' and (m.valid_until is null or m.valid_until >= v_today)
         and a.status = 'active' and coalesce(a.notification_prefs ->> 'promotions', 'true') = 'true'
    ) c
   where c.audience_group = any (p_audiences)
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
revoke execute on function app_private.queue_offer_push(uuid, uuid, uuid, app.offer_type, text[], text, integer) from public, anon, authenticated;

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
  perform app_private.queue_offer_push(new.school_id, new.partner_id, new.id, new.offer_type, new.audiences, new.title, null);
  return new;
end;
$$;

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
    select bn.id, bn.school_id, bn.partner_id, bn.offer_type, bn.audiences, bn.title, bn.winback_days
      from app.benefits bn
      join app.partnerships ps on ps.id = bn.partnership_id and ps.status = 'active'
      join app.partners p on p.id = bn.partner_id and p.status = 'active'
     where bn.offer_type in ('aniversario', 'reconquista') and bn.status = 'active' and bn.approval_status = 'approved'
       and (bn.starts_at is null or bn.starts_at <= now()) and (bn.ends_at is null or bn.ends_at > now())
  loop
    v_total := v_total + app_private.queue_offer_push(b.school_id, b.partner_id, b.id, b.offer_type, b.audiences, b.title, b.winback_days);
  end loop;
  return v_total;
end;
$$;

drop function if exists app_private.queue_offer_push(uuid, uuid, uuid, app.offer_type, app.benefit_audience, text, integer);

select app_private.lock_down_functions();
