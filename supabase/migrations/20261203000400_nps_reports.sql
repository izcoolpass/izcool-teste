-- =============================================================================================
-- D152 · NPS after a use, D153 · day-1 monthly report notices
--
--   * app.nps_responses: one row per question asked. The row is created up-front, by the trigger below, with
--     `score` null; answering fills it. Member and notification links are ON DELETE SET NULL, so erasing a
--     member (D100) or an account keeps the score, anonymous. RLS on, no grant, no policy: sessions never
--     read it, the statistics read it on the privileged connection and show only sums (>= 5 answers).
--   * app_private.request_nps(): AFTER INSERT row trigger on app.redemptions (partitioned: the trigger is cloned
--     to every partition, present and future). For an approved, non-courtesy use by a card with a login it
--     queues ONE `nps_request` notice per account and store per 30 days. An advisory lock on (account, store)
--     closes the race of two uses at the same time.
--   * app.answer_nps(notification, score): the only session entry point. Guards that the notice is the caller's,
--     is an nps_request, and is not answered yet; sets the score and marks the notice read. No audit row: the
--     audit log stores the actor, and a score must not be tied to a person.
--   * app.monthly_report_notices: marker of the day-1 job, one row per (report month, account, area). The job
--     inserts the markers with ON CONFLICT DO NOTHING and notifies only the accounts it just marked, so
--     running it twice the same day sends nothing new.
--
-- New session-callable function (for the lock_down_functions allowlist): app.answer_nps(uuid,integer).
-- =============================================================================================

-- 1. NPS responses ---------------------------------------------------------------------------------
create table if not exists app.nps_responses (
  id              uuid primary key default gen_random_uuid(),
  notification_id uuid unique references app.notifications (id) on delete set null,
  partner_id      uuid not null references app.partners (id) on delete restrict,
  school_id       uuid not null references app.schools (id) on delete restrict,
  member_id       uuid references app.members (id) on delete set null,
  score           smallint check (score is null or score between 0 and 10),
  answered_at     timestamptz,
  created_at      timestamptz not null default now(),
  constraint nps_responses_answered check ((score is null) = (answered_at is null))
);
create index if not exists nps_responses_partner_idx on app.nps_responses (partner_id, answered_at desc) where score is not null;
create index if not exists nps_responses_school_idx on app.nps_responses (school_id, answered_at desc) where score is not null;
create index if not exists nps_responses_member_idx on app.nps_responses (member_id) where member_id is not null;
create index if not exists nps_responses_partner_created_idx on app.nps_responses (partner_id, created_at desc);

alter table app.nps_responses enable row level security;
revoke all on app.nps_responses from public, anon, authenticated;

-- 2. The question, queued by the use itself ----------------------------------------------------------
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
  select m.account_id into v_account from app.members m where m.id = new.member_id;
  if v_account is null then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtext('nps:' || v_account::text || ':' || new.partner_id::text));
  if exists (
    select 1
      from app.notifications n
      join app.nps_responses r on r.notification_id = n.id
     where n.account_id = v_account and n.kind = 'nps_request' and n.created_at > now() - interval '30 days'
       and r.partner_id = new.partner_id
  ) then
    return null;
  end if;
  select p.trade_name into v_store from app.partners p where p.id = new.partner_id;
  insert into app.notifications (account_id, school_id, kind, title, body, deep_link)
  values (v_account, new.school_id, 'nps_request', 'Você indicaria ' || left(v_store, 90) || '?',
          'Toque numa nota de 0 a 10. Leva um segundo.', '/carteirinha/notificacoes')
  returning id into v_notification;
  insert into app.nps_responses (notification_id, partner_id, school_id, member_id)
  values (v_notification, new.partner_id, new.school_id, new.member_id);
  return null;
end;
$$;
revoke execute on function app_private.request_nps() from public, anon, authenticated;

drop trigger if exists redemptions_request_nps on app.redemptions;
create trigger redemptions_request_nps after insert on app.redemptions
  for each row when (new.status = 'approved' and not new.courtesy and new.member_id is not null)
  execute function app_private.request_nps();

-- 3. The answer ----------------------------------------------------------------------------------
-- status: 'ok' | 'not_found' (not the caller's, not an nps_request, or unknown) | 'answered' (already has a score).
create or replace function app.answer_nps(p_notification_id uuid, p_score integer)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_response uuid;
  v_score smallint;
begin
  if not app.current_account_is_active() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_score is null or p_score not between 0 and 10 then
    raise exception 'invalid score' using errcode = '22023';
  end if;
  select r.id, r.score into v_response, v_score
    from app.nps_responses r
    join app.notifications n on n.id = r.notification_id
   where n.id = p_notification_id and n.account_id = (select auth.uid()) and n.kind = 'nps_request'
     for update of r;
  if v_response is null then
    return 'not_found';
  end if;
  if v_score is not null then
    return 'answered';
  end if;
  update app.nps_responses set score = p_score, answered_at = now() where id = v_response;
  update app.notifications set read_at = coalesce(read_at, now()) where id = p_notification_id;
  return 'ok';
end;
$$;
revoke execute on function app.answer_nps(uuid, integer) from public, anon;
grant execute on function app.answer_nps(uuid, integer) to authenticated;

-- 4. Day-1 notices marker ----------------------------------------------------------------------------
create table if not exists app.monthly_report_notices (
  report_month date not null check (extract(day from report_month) = 1),
  account_id   uuid not null references app.accounts (id) on delete cascade,
  area         text not null check (area in ('escola', 'parceiro')),
  created_at   timestamptz not null default now(),
  primary key (report_month, account_id, area)
);
create index if not exists monthly_report_notices_account_idx on app.monthly_report_notices (account_id);

alter table app.monthly_report_notices enable row level security;
revoke all on app.monthly_report_notices from public, anon, authenticated;
