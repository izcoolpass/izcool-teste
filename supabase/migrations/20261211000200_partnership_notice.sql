-- =============================================================================================
-- D142 follow-up (validation round 2026-12-11) · A partnership pause, resume or end is told to the
-- other side, with the reason and since when.
--
--   * app.partnerships gets status_reason (10–300 chars, required by the use case for pause and end),
--     status_changed_at and status_changed_by ('school' | 'partner' | 'platform'). The guard sets the last
--     two on every status change and clears the reason when the parceria is active or pending again, so the
--     store's Painel reads its paused/ended parcerias as its own session (no history grant needed).
--   * app.partnership_status_history gets reason and side, copied by the existing trigger, so the admin
--     statistics can split pauses by who made them. Old rows: side is derived from who changed them.
--   * AFTER UPDATE trigger app_private.notify_partnership_changed: same transaction as the change and its
--     audit row. School (or platform) pauses, resumes or ends → the store's owner accounts; the store
--     pauses → the school's coordination. Kind 'partnership_changed' (20261211000050).
--   * No new session-callable function: the trigger function's EXECUTE is revoked explicitly instead of
--     re-running lock_down_functions(); the guard and the history writer keep their signatures (and ACLs).
-- =============================================================================================

-- 1. Columns ---------------------------------------------------------------------------------------
alter table app.partnerships add column if not exists status_reason text;
alter table app.partnerships add column if not exists status_changed_at timestamptz not null default now();
alter table app.partnerships add column if not exists status_changed_by text;
alter table app.partnerships drop constraint if exists partnerships_status_reason_check;
alter table app.partnerships add constraint partnerships_status_reason_check
  check (status_reason is null or char_length(status_reason) between 10 and 300);
alter table app.partnerships drop constraint if exists partnerships_status_changed_by_check;
alter table app.partnerships add constraint partnerships_status_changed_by_check
  check (status_changed_by is null or status_changed_by in ('school', 'partner', 'platform'));
-- The store's Painel lists its paused and recently ended parcerias.
create index if not exists partnerships_partner_changed_idx on app.partnerships (partner_id, status_changed_at desc) where status in ('paused', 'ended');

alter table app.partnership_status_history add column if not exists reason text;
alter table app.partnership_status_history add column if not exists side text;
alter table app.partnership_status_history drop constraint if exists partnership_status_history_side_check;
alter table app.partnership_status_history add constraint partnership_status_history_side_check
  check (side is null or side in ('school', 'partner', 'platform'));

-- The session writes the reason together with the status; the guard decides the rest.
grant update (status, status_reason) on app.partnerships to authenticated;

-- 2. Guard: same rules as 20260928000500, plus who/when/why ----------------------------------------
create or replace function app_private.partnerships_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_is_school boolean := false;
  v_is_partner boolean := false;
begin
  if new.school_id <> old.school_id or new.partner_id <> old.partner_id then
    raise exception 'partnership parties are immutable' using errcode = 'P0001';
  end if;
  if new.status is not distinct from old.status then
    -- The reason belongs to a status change: it is never edited on its own.
    new.status_reason := old.status_reason;
    return new;
  end if;
  if v_actor is not null then
    v_is_school := new.school_id in (select app.administered_school_ids());
    v_is_partner := new.partner_id in (select app.owned_partner_ids());
    if not (
      (old.status = 'pending' and new.status = 'active' and v_is_partner) or
      (old.status = 'active' and new.status = 'paused' and (v_is_partner or v_is_school)) or
      (old.status = 'paused' and new.status = 'active' and v_is_school) or
      (new.status = 'ended' and v_is_school) or
      (old.status = 'ended' and new.status = 'pending' and v_is_school)
    ) then
      raise exception 'transition % → % not allowed for this actor', old.status, new.status using errcode = '42501', hint = 'partnership_transition';
    end if;
    if old.status = 'pending' and new.status = 'active' then
      new.accepted_by := v_actor;
    end if;
  end if;
  if new.status = 'active' and new.started_at is null then
    new.started_at := now();
  end if;
  new.ended_at := case when new.status = 'ended' then now() else null end;
  new.status_changed_at := now();
  new.status_changed_by := case when v_actor is null then 'platform' when v_is_partner and not v_is_school then 'partner' else 'school' end;
  if new.status not in ('paused', 'ended') then
    new.status_reason := null;
  end if;
  return new;
end;
$$;

-- 3. History writer: same row, plus reason and side ------------------------------------------------
create or replace function app_private.record_partnership_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return null;
  end if;
  insert into app.partnership_status_history (partner_id, partnership_id, school_id, status, previous, changed_by, reason, side)
  values (new.partner_id, new.id, new.school_id, new.status::text,
          case when tg_op = 'UPDATE' then old.status::text end, (select auth.uid()),
          new.status_reason, case when tg_op = 'UPDATE' then new.status_changed_by end);
  return null;
end;
$$;

-- 4. The notice --------------------------------------------------------------------------------------
create or replace function app_private.notify_partnership_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school text;
  v_org text;
  v_tz text;
  v_store text;
  v_when text;
  v_reason text := coalesce('Motivo: ' || rtrim(new.status_reason, '.') || '. ', '');
  v_accounts uuid[];
  v_title text;
  v_body text;
  v_link text;
begin
  select s.name, case s.kind when 'company' then 'empresa' else 'escola' end, s.time_zone
    into v_school, v_org, v_tz
    from app.schools s where s.id = new.school_id;
  select p.trade_name into v_store from app.partners p where p.id = new.partner_id;
  v_when := to_char(now() at time zone coalesce(v_tz, 'America/Sao_Paulo'), 'DD/MM/YYYY "às" HH24:MI');

  if new.status_changed_by = 'partner' then
    -- The store paused: the school's (or company's) coordination is told.
    select array_agg(distinct ra.account_id) into v_accounts
      from app.role_assignments ra join app.accounts a on a.id = ra.account_id and a.status = 'active'
     where ra.role = 'school_admin' and ra.status = 'active' and ra.school_id = new.school_id;
    v_title := 'Parceria pausada pela loja ' || v_store;
    v_body := 'A loja ' || v_store || ' pausou a parceria em ' || v_when || '. ' || v_reason
           || 'Enquanto estiver pausada, as ofertas da loja não aparecem para quem tem a carteirinha e não valem no balcão. '
           || 'Você pode retomar a parceria na lista de lojas parceiras.';
    v_link := '/escola/parceiros';
  else
    -- The school (or the platform) changed it: the store's owner accounts are told.
    select array_agg(distinct ra.account_id) into v_accounts
      from app.role_assignments ra join app.accounts a on a.id = ra.account_id and a.status = 'active'
     where ra.role = 'partner_owner' and ra.status = 'active' and ra.partner_id = new.partner_id;
    v_link := '/parceiro/escolas';
    if new.status = 'paused' then
      v_title := 'Parceria pausada: ' || v_school;
      v_body := 'A ' || v_org || ' ' || v_school || ' pausou a parceria em ' || v_when || '. ' || v_reason
             || 'Enquanto estiver pausada, suas ofertas não aparecem para quem tem a carteirinha dessa ' || v_org
             || ' e não valem no balcão. Só a ' || v_org || ' pode retomar.';
    elsif new.status = 'active' then
      v_title := 'Parceria retomada: ' || v_school;
      v_body := 'A ' || v_org || ' ' || v_school || ' retomou a parceria em ' || v_when
             || '. Suas ofertas voltaram a aparecer para quem tem a carteirinha dessa ' || v_org || ' e valem de novo no balcão.';
    else
      v_title := 'Parceria encerrada: ' || v_school;
      v_body := 'A ' || v_org || ' ' || v_school || ' encerrou a parceria em ' || v_when || '. ' || v_reason
             || 'Suas ofertas para essa ' || v_org || ' saíram do catálogo. Para voltar, a ' || v_org || ' precisa enviar um novo convite.';
    end if;
  end if;

  if v_accounts is null then
    return null;
  end if;
  insert into app.notifications (account_id, school_id, kind, title, body, deep_link)
  select a, new.school_id, 'partnership_changed', left(v_title, 120), left(v_body, 500), v_link from unnest(v_accounts) as a;
  return null;
end;
$$;
revoke execute on function app_private.notify_partnership_changed() from public, anon, authenticated;

drop trigger if exists partnerships_notify on app.partnerships;
create trigger partnerships_notify after update of status on app.partnerships
  for each row when (old.status in ('active', 'paused') and new.status in ('active', 'paused', 'ended') and old.status is distinct from new.status)
  execute function app_private.notify_partnership_changed();

-- 5. Backfill (re-runnable) ----------------------------------------------------------------------------
-- Old history rows: who made the change, from the account that made it.
update app.partnership_status_history h
   set side = case
     when h.changed_by is null then 'platform'
     when exists (select 1 from app.role_assignments ra
                   where ra.account_id = h.changed_by and ra.role = 'partner_owner' and ra.partner_id = h.partner_id) then 'partner'
     else 'school' end
 where h.partnership_id is not null and h.previous is not null and h.side is null;

-- Since when each parceria is in its current status, and who put it there.
update app.partnerships ps
   set status_changed_at = coalesce(
         (select max(h.changed_at) from app.partnership_status_history h where h.partnership_id = ps.id and h.status = ps.status::text),
         ps.ended_at, ps.started_at, ps.created_at),
       status_changed_by = coalesce(ps.status_changed_by,
         (select h.side from app.partnership_status_history h
           where h.partnership_id = ps.id and h.status = ps.status::text order by h.changed_at desc limit 1));
