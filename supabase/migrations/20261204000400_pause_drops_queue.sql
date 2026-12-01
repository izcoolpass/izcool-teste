-- =============================================================================================
-- D155 · Opus review: pausing a push type drops what was already queued for it
--
--   claimDue already skipped rows of a paused source, but they kept is_push = true and sent_at = null: unpausing within
--   the 24 h push window sent them late, and while held they counted in every account's weekly cap. Saving the platform
--   settings now turns the queued, unsent pushes of every paused source into inbox-only notices (they stay in the inbox).
--   'system' is never paused. The claim filter stays as a safety net.
-- =============================================================================================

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
  update app.notifications n set is_push = false
    from app.notification_sends s
   where s.id = n.send_id and n.is_push and n.sent_at is null and s.source <> 'system' and app_private.push_paused(s.source);
  perform app.write_audit('platform_push_settings.changed', 'platform_push_settings', null, null, null, v_before, v_after, null);
end;
$$;
