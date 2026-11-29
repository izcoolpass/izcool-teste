-- =============================================================================================
-- D145 · Member notifications inbox
--
--   * Automatic notices are written by AFTER UPDATE triggers, so they live in the SAME transaction as
--     the decision whoever runs it (a member session, the staff session or the privileged connection):
--     photo approved or refused, correction request decided, dependent approved or refused (holder
--     only), card suspended or reactivated. A trigger cannot be forgotten by a new caller.
--   * Recipients of a card: its own account and, for a minor, the active guardians (student) or the
--     holder (dependent), once per account. "Carteirinha de <first name>" heads the copy for the others.
--   * app.school_notices keeps what a school sent (the audit row carries only the count and audience).
--   * app.send_school_notice / app.school_notice_audience are the only new session-callable functions:
--     the session has no INSERT on notifications, and the school_admin guard, the weekly cap and the
--     fan-out (ONE insert-select) live inside them. Added to the lock_down_functions allowlist.
--   * app.notification_kind gets 'card_status_changed'.
-- =============================================================================================

alter type app.notification_kind add value if not exists 'card_status_changed';

-- 0. deep_link: an internal path only; '//host' (protocol-relative) is refused.
alter table app.notifications drop constraint if exists notifications_deep_link_check;
alter table app.notifications add constraint notifications_deep_link_check
  check (deep_link ~ '^/([A-Za-z0-9_\-?=&.][A-Za-z0-9/_\-?=&.]{0,199})?$');

-- 1. What a school sent --------------------------------------------------------------------------
create table if not exists app.school_notices (
  id              uuid primary key default gen_random_uuid(),
  school_id       uuid not null references app.schools (id) on delete restrict,
  created_by      uuid references app.accounts (id) on delete set null,
  title           text not null check (char_length(title) between 2 and 120),
  audience        text not null check (audience in ('all', 'students', 'employees', 'dependents')),
  recipient_count integer not null check (recipient_count > 0),
  created_at      timestamptz not null default now()
);
create index if not exists school_notices_school_idx on app.school_notices (school_id, created_at desc);
create index if not exists school_notices_created_by_idx on app.school_notices (created_by) where created_by is not null;

alter table app.school_notices enable row level security;
revoke all on app.school_notices from public, anon, authenticated;
grant select on app.school_notices to authenticated;
select app_private.reset_policies('school_notices');
create policy school_notices_read on app.school_notices for select to authenticated
  using (school_id in (select app.managed_school_ids()));

-- 2. Recipients ----------------------------------------------------------------------------------
-- The accounts told about one card; `own` marks the card's own account (it reads the copy without the "Carteirinha de" head).
create or replace function app_private.card_recipients(p_member_id uuid)
returns table (account_id uuid, own boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with card as (
    select m.id, m.kind, m.account_id, m.birth_date, s.time_zone
      from app.members m join app.schools s on s.id = m.school_id
     where m.id = p_member_id
  ), minor as (
    select (now() at time zone c.time_zone)::date < (c.birth_date + interval '18 years')::date as is_minor from card c
  ), everyone as (
    select c.account_id, true as own from card c where c.account_id is not null
    union all
    select g.guardian_account_id, false
      from card c join app.guardianships g on g.member_id = c.id and g.status = 'active'
     where c.kind = 'student' and (select is_minor from minor)
    union all
    select h.account_id, false
      from card c
      join app.dependent_links l on l.member_id = c.id and l.status = 'approved'
      join app.members h on h.id = l.holder_member_id and h.account_id is not null
     where c.kind = 'dependent' and (select is_minor from minor)
  )
  select e.account_id, bool_or(e.own) from everyone e group by e.account_id;
$$;

-- 3. Writers -------------------------------------------------------------------------------------
create or replace function app_private.notify_accounts(p_accounts uuid[], p_school_id uuid, p_kind app.notification_kind, p_title text, p_body text, p_link text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into app.notifications (account_id, school_id, kind, title, body, deep_link)
  select a, p_school_id, p_kind, left(p_title, 120), left(p_body, 500), p_link from unnest(p_accounts) as a;
$$;

-- One notice per account of the card; never the CPF, never the full name.
create or replace function app_private.notify_card(p_member_id uuid, p_kind app.notification_kind, p_title text, p_body text, p_link text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_school uuid;
  v_first text;
begin
  select m.school_id, split_part(m.full_name, ' ', 1) into v_school, v_first from app.members m where m.id = p_member_id;
  if v_school is null then
    return;
  end if;
  insert into app.notifications (account_id, school_id, kind, title, body, deep_link)
  select r.account_id, v_school, p_kind,
         case when r.own then left(p_title, 120) else left('Carteirinha de ' || v_first || ': ' || p_title, 120) end,
         left(p_body, 500), p_link
    from app_private.card_recipients(p_member_id) r;
end;
$$;

-- 4. The automatic notices (same transaction as the decision) --------------------------------------
create or replace function app_private.notify_photo_decided()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
begin
  if new.status = 'approved' then
    perform app_private.notify_card(new.member_id, 'photo_approved', 'Foto aprovada', 'A foto da carteirinha foi aprovada e já aparece no balcão.', '/carteirinha/foto');
  else
    -- Same labels as REJECTION_LABEL in src/modules/membership/domain/photo.ts.
    v_reason := case new.rejection_reason
      when 'rosto_nao_visivel' then 'Rosto não aparece bem'
      when 'foto_de_grupo' then 'Foto com outras pessoas'
      when 'oculos_escuros' then 'Óculos escuros'
      when 'bone_ou_chapeu' then 'Boné ou chapéu'
      when 'baixa_qualidade' then 'Foto escura, tremida ou sem foco'
      when 'com_filtro' then 'Foto com filtro ou edição'
      when 'conteudo_improprio' then 'Conteúdo impróprio'
      when 'nao_e_a_pessoa' then 'Não é a pessoa da carteirinha'
      else 'Foto não aceita'
    end;
    perform app_private.notify_card(new.member_id, 'photo_rejected', 'Foto recusada',
      'Motivo: ' || v_reason || coalesce('. ' || nullif(new.rejection_note, ''), '') || '. Envie uma nova foto.', '/carteirinha/foto');
  end if;
  return null;
end;
$$;
drop trigger if exists member_photos_notify on app.member_photos;
create trigger member_photos_notify after update of status on app.member_photos
  for each row when (old.status = 'pending' and new.status in ('approved', 'rejected'))
  execute function app_private.notify_photo_decided();

create or replace function app_private.notify_change_request_decided()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_field text := case new.field::text when 'full_name' then 'o nome' when 'cpf' then 'o CPF' when 'birth_date' then 'a data de nascimento' else 'o dado' end;
begin
  if new.status = 'approved' then
    perform app_private.notify_card(new.member_id, 'change_request_decided', 'Correção aprovada', 'O pedido para corrigir ' || v_field || ' foi aprovado.', '/carteirinha/dados');
  else
    perform app_private.notify_card(new.member_id, 'change_request_decided', 'Correção recusada',
      'O pedido para corrigir ' || v_field || ' foi recusado.' || coalesce(' Motivo: ' || nullif(new.reason, ''), ''), '/carteirinha/dados');
  end if;
  return null;
end;
$$;
drop trigger if exists change_requests_notify on app.change_requests;
create trigger change_requests_notify after update of status on app.change_requests
  for each row when (old.status = 'pending' and new.status in ('approved', 'rejected'))
  execute function app_private.notify_change_request_decided();

-- The holder is the recipient (an adult dependent is invited by e-mail instead).
create or replace function app_private.notify_dependent_decided()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_first text;
  v_holder uuid;
begin
  select split_part(d.full_name, ' ', 1) into v_first from app.members d where d.id = new.member_id;
  select h.account_id into v_holder from app.members h where h.id = new.holder_member_id;
  if v_holder is null then
    return null;
  end if;
  if new.status = 'approved' then
    perform app_private.notify_accounts(array[v_holder], new.school_id, 'dependent_approved', 'Dependente aprovado',
      'O pedido para incluir ' || v_first || ' como dependente foi aprovado.', '/carteirinha/dependentes');
  else
    perform app_private.notify_accounts(array[v_holder], new.school_id, 'dependent_rejected', 'Dependente recusado',
      'O pedido para incluir ' || v_first || ' como dependente foi recusado.' || coalesce(' Motivo: ' || nullif(new.rejection_reason, ''), ''), '/carteirinha/dependentes');
  end if;
  return null;
end;
$$;
drop trigger if exists dependent_links_notify on app.dependent_links;
create trigger dependent_links_notify after update of status on app.dependent_links
  for each row when (old.status = 'pending' and new.status in ('approved', 'rejected'))
  execute function app_private.notify_dependent_decided();

-- Suspended and reactivated only (a cancelled or graduated card is not a "decision" the member waits on).
create or replace function app_private.notify_card_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'suspended' then
    -- D18: a dependent follows its holder; the holder row already carries its new status when this AFTER trigger runs.
    if new.kind = 'dependent' and exists (
         select 1 from app.dependent_links l join app.members h on h.id = l.holder_member_id
          where l.member_id = new.id and l.status in ('pending', 'approved') and h.status <> 'active') then
      perform app_private.notify_card(new.id, 'card_status_changed', 'Carteirinha suspensa', 'A carteirinha foi suspensa junto com a carteirinha do titular e não vale nas lojas até ser reativada. Procure a secretaria.', '/carteirinha');
    else
      perform app_private.notify_card(new.id, 'card_status_changed', 'Carteirinha suspensa', 'A carteirinha foi suspensa e não vale nas lojas até ser reativada. Procure a secretaria.', '/carteirinha');
    end if;
  else
    perform app_private.notify_card(new.id, 'card_status_changed', 'Carteirinha reativada', 'A carteirinha foi reativada e já vale de novo nas lojas.', '/carteirinha');
  end if;
  return null;
end;
$$;
drop trigger if exists members_notify_status on app.members;
create trigger members_notify_status after update of status on app.members
  for each row when ((old.status = 'active' and new.status = 'suspended') or (old.status = 'suspended' and new.status = 'active'))
  execute function app_private.notify_card_status();

-- 5. School notice ---------------------------------------------------------------------------------
-- Active members with a login in the audience, plus the guardians of minor students (all, students) and the holders of
-- minor dependents (all, dependents): minors have no login of their own.
create or replace function app_private.notice_recipients(p_school_id uuid, p_audience text)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.account_id
    from app.members m
   where m.school_id = p_school_id and m.status = 'active' and m.account_id is not null
     and case p_audience when 'all' then true when 'students' then m.kind = 'student' when 'employees' then m.kind = 'employee' when 'dependents' then m.kind = 'dependent' else false end
  union
  select g.guardian_account_id
    from app.guardianships g
    join app.members m on m.id = g.member_id and m.school_id = g.school_id
    join app.schools s on s.id = m.school_id
   where g.school_id = p_school_id and p_audience in ('all', 'students') and m.status = 'active'
     and app_private.ward_is_open(g.status, m.status, m.birth_date, s.time_zone)
  union
  select h.account_id
    from app.dependent_links l
    join app.members d on d.id = l.member_id and d.school_id = l.school_id and d.status = 'active'
    join app.members h on h.id = l.holder_member_id and h.school_id = l.school_id and h.status = 'active' and h.account_id is not null
    join app.schools s on s.id = l.school_id
   where l.school_id = p_school_id and p_audience in ('all', 'dependents') and l.status = 'approved'
     and (now() at time zone s.time_zone)::date < (d.birth_date + interval '18 years')::date;
$$;

-- Only a school_admin ASSIGNED to this school writes a notice (a super admin does not: it is no one's school office).
create or replace function app_private.is_school_admin_of(p_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from app.role_assignments ra
      join app.accounts a on a.id = ra.account_id and a.status = 'active'
     where ra.account_id = (select auth.uid()) and ra.status = 'active' and ra.role = 'school_admin' and ra.school_id = p_school_id
  );
$$;

create or replace function app.school_notice_audience(p_school_id uuid, p_audience text)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.current_account_is_active() or p_school_id is null or not app_private.is_school_admin_of(p_school_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select count(*)::int from app_private.notice_recipients(p_school_id, p_audience));
end;
$$;

-- At most 3 notices per school in any 7 days. status: 'ok' | 'cap' | 'empty'.
create or replace function app.send_school_notice(p_school_id uuid, p_title text, p_body text, p_audience text)
returns table (status text, recipients integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_count integer;
begin
  if not app.current_account_is_active() or p_school_id is null or not app_private.is_school_admin_of(p_school_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if coalesce(char_length(p_title), 0) not between 2 and 120 or coalesce(char_length(p_body), 0) not between 2 and 500 or p_audience is null or p_audience not in ('all', 'students', 'employees', 'dependents') then
    raise exception 'invalid notice' using errcode = '22023';
  end if;
  -- Two simultaneous sends of one school queue here, so the cap cannot be beaten by a race.
  perform pg_advisory_xact_lock(hashtext('school_notice:' || p_school_id::text));
  if (select count(*) from app.school_notices n where n.school_id = p_school_id and n.created_at > now() - interval '7 days') >= 3 then
    return query select 'cap'::text, 0;
    return;
  end if;
  insert into app.notifications (account_id, school_id, kind, title, body)
  select r, p_school_id, 'school_notice', p_title, p_body from app_private.notice_recipients(p_school_id, p_audience) as r;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    return query select 'empty'::text, 0;
    return;
  end if;
  insert into app.school_notices (school_id, created_by, title, audience, recipient_count)
  values (p_school_id, (select auth.uid()), p_title, p_audience, v_count) returning id into v_id;
  perform app.write_audit('school_notice.sent', 'school', p_school_id, p_school_id, null, null,
    jsonb_build_object('notice_id', v_id, 'audience', p_audience, 'recipients', v_count), null);
  return query select 'ok'::text, v_count;
end;
$$;

-- 6. Lock-down: the previous allowlist plus the two functions above --------------------------------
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
    'app.send_school_notice(uuid,text,text,text)', 'app.school_notice_audience(uuid,text)'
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
