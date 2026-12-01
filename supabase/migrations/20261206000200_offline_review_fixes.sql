-- =============================================================================================
-- D156 · Opus review fixes
--
--   * app_private.benefit_window_at(rule, time zone, at): the calendar window of a limit rule anchored at ANY instant
--     (same semantics as benefit_window, which stays untouched and keeps serving the online counter). An offline use dated
--     yesterday is checked against yesterday's window too, so crossing midnight cannot dodge a per-day limit.
--   * app_private.notify_offline_refused: now ONE summary notification per batch per school (to that school's active
--     school admins and the store's active partner owners), with its own send row (source 'offline'): the caller builds the
--     body (codes and reasons only, never a name or a CPF). The 4-argument version of 20261206000100 is dropped.
-- =============================================================================================

create or replace function app_private.benefit_window_at(p_rule app.limit_rule, p_time_zone text, p_at timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with local as (select (p_at at time zone p_time_zone) as at_local),
  bounds as (
    select case p_rule
             when 'per_day' then date_trunc('day', at_local)
             when 'per_week' then date_trunc('week', at_local)
             when 'per_month' then date_trunc('month', at_local)
             when 'per_semester' then date_trunc('year', at_local) + case when extract(month from at_local) > 6 then interval '6 months' else interval '0' end
             when 'per_year' then date_trunc('year', at_local)
           end as start_local,
           case p_rule
             when 'per_day' then interval '1 day'
             when 'per_week' then interval '1 week'
             when 'per_month' then interval '1 month'
             when 'per_semester' then interval '6 months'
             when 'per_year' then interval '1 year'
           end as span
      from local
  )
  select start_local at time zone p_time_zone, (start_local + span) at time zone p_time_zone from bounds where start_local is not null;
$$;

drop function if exists app_private.notify_offline_refused(uuid, uuid, text, text);
create or replace function app_private.notify_offline_refused(p_partner_id uuid, p_school_id uuid, p_body text, p_count integer)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_send uuid;
  v_count integer;
begin
  if p_count is null or p_count < 1 or p_body is null then
    return 0;
  end if;
  insert into app.notification_sends (source, school_id, partner_id, title)
  values ('offline', p_school_id, p_partner_id, 'Usos offline recusados') returning id into v_send;

  insert into app.notifications (account_id, school_id, kind, title, body, deep_link, is_push, send_id)
  select r.account_id, null, 'offline_invalidated', 'Usos offline recusados', left(p_body, 500), '/avisos', true, v_send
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

-- New functions start executable by PUBLIC: close them again (allowlist unchanged).
select app_private.lock_down_functions();
