-- =============================================================================================
-- D149 · The five remaining offer types: evento, estoque_limitado, reconquista, horario_morto, progressiva
--
--   * New columns on `benefits`: `winback_days` (reconquista), `progressive_every` and
--     `progressive_discount_value` (progressiva), `notify_members` (horario_morto: the store asks to warn the members;
--     only stored here, the push is sent elsewhere). Owners get insert/update on them like on the other terms.
--   * CHECK constraints per type, so a session or a bug cannot store half an offer:
--       evento           starts_at and ends_at set
--       estoque_limitado max_redemptions set, at most 10000
--       reconquista      winback_days set (30-180); null for every other type
--       horario_morto    not all 7 weekdays or a from/to time window; notify_members false for every other type
--       progressiva      progressive_every (2-10) and a bigger discount, percent or fixed only; null for every other type
--   * `benefits_enforce_rules`: the "type not available yet" gate is gone (all nine types exist), an event lasts at
--     most 31 days and cannot already be over (hints `event_too_long`, `event_in_past`), and the fields above count as
--     terms that send a manual-mode offer back to review. The monthly promotion cap is untouched: it still counts
--     every offer created this month for the parceria whose type is not `permanente`.
--   * Cancelling a use already gives the stock unit back (`redemptions_count - 1` inside the counter transaction), and
--     the counter's verdict already refuses `esgotado` at `redemptions_count >= max_redemptions`: no change needed.
-- =============================================================================================

alter table app.benefits
  add column if not exists winback_days smallint,
  add column if not exists progressive_every smallint,
  add column if not exists progressive_discount_value numeric(10,2),
  add column if not exists notify_members boolean not null default false;

alter table app.benefits drop constraint if exists benefits_winback_days_range;
alter table app.benefits add constraint benefits_winback_days_range check (winback_days is null or winback_days between 30 and 180);
alter table app.benefits drop constraint if exists benefits_progressive_every_range;
alter table app.benefits add constraint benefits_progressive_every_range check (progressive_every is null or progressive_every between 2 and 10);

alter table app.benefits drop constraint if exists benefits_event_window;
alter table app.benefits add constraint benefits_event_window check (offer_type <> 'evento' or (starts_at is not null and ends_at is not null));

alter table app.benefits drop constraint if exists benefits_limited_stock;
alter table app.benefits add constraint benefits_limited_stock check (offer_type <> 'estoque_limitado' or (max_redemptions is not null and max_redemptions <= 10000));

alter table app.benefits drop constraint if exists benefits_winback;
alter table app.benefits add constraint benefits_winback check ((offer_type = 'reconquista') = (winback_days is not null));

alter table app.benefits drop constraint if exists benefits_dead_hours;
alter table app.benefits add constraint benefits_dead_hours check (
  offer_type <> 'horario_morto' or cardinality(valid_weekdays) < 7 or (valid_from_time is not null and valid_to_time is not null)
);

alter table app.benefits drop constraint if exists benefits_notify_members;
alter table app.benefits add constraint benefits_notify_members check (not notify_members or offer_type = 'horario_morto');

alter table app.benefits drop constraint if exists benefits_progressive;
alter table app.benefits add constraint benefits_progressive check (
  (offer_type = 'progressiva') = (progressive_every is not null and progressive_discount_value is not null)
  and (progressive_every is null) = (progressive_discount_value is null)
  and (
    offer_type <> 'progressiva'
    or (discount_type in ('percent', 'fixed')
        and progressive_discount_value > discount_value
        and (discount_type <> 'percent' or progressive_discount_value <= 100)
        and (discount_type <> 'fixed' or progressive_discount_value <= 100000))
  )
);

grant insert (winback_days, progressive_every, progressive_discount_value, notify_members),
      update (winback_days, progressive_every, progressive_discount_value, notify_members)
   on app.benefits to authenticated;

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
        new.title, new.description, new.terms, new.offer_type, new.discount_type, new.discount_value, new.audience,
        new.limit_rule, new.limit_qty, new.limit_scope, new.cooldown_hours, new.valid_weekdays, new.valid_from_time, new.valid_to_time,
        new.starts_at, new.ends_at, new.max_redemptions,
        new.winback_days, new.progressive_every, new.progressive_discount_value, new.notify_members
      ) is distinct from (
        old.title, old.description, old.terms, old.offer_type, old.discount_type, old.discount_value, old.audience,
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

select app_private.lock_down_functions();
