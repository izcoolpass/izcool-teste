-- =============================================================================================
-- D143 · Tipo do cliente: Escola ou Empresa.
--
--   * app.schools.kind   'school' (default, every current client) or 'company'. Only the screen words change
--                        (alunos/funcionários → colaboradores, coordenação → RH); routes and code stay.
--   * Set by the super admin only: at creation (privileged insert) and in the support edit (own session,
--                        RLS `schools_update` = super admin, column grant below, audited by the use case).
--   * app.my_session_context carries `client_kind` on every school-scoped profile, so pages pick the words
--                        without another query.
-- =============================================================================================

do $$
begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace where n.nspname = 'app' and t.typname = 'client_kind') then
    create type app.client_kind as enum ('school', 'company');
  end if;
end $$;

alter table app.schools add column if not exists kind app.client_kind not null default 'school';
-- Creation runs on the privileged connection; sessions (super admin, RLS `schools_update`) only edit it.
grant update (kind) on app.schools to authenticated;

create or replace function app.my_session_context(p_session_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'account', jsonb_build_object(
      'id', a.id, 'full_name', a.full_name, 'email', a.email, 'status', a.status, 'mfa_required', a.mfa_required),
    'session_live', exists (select 1 from auth.sessions s where s.id = p_session_id and s.user_id = a.id),
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', ra.id, 'role', ra.role, 'network_id', ra.network_id, 'school_id', ra.school_id, 'partner_id', ra.partner_id,
               'scope_name', coalesce(n.name, s.name, p.trade_name), 'client_kind', s.kind)
             order by ra.created_at)
        from app.role_assignments ra
        left join app.networks n on n.id = ra.network_id
        left join app.schools s on s.id = ra.school_id
        left join app.partners p on p.id = ra.partner_id
       where ra.account_id = a.id and ra.status = 'active'), '[]'::jsonb),
    'cards', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'kind', m.kind, 'status', m.status, 'school_id', m.school_id, 'scope_name', s.name, 'client_kind', s.kind)
             order by m.created_at)
        from app.members m
        join app.schools s on s.id = m.school_id
       where m.account_id = a.id), '[]'::jsonb),
    'guardians', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', g.id, 'member_id', m.id, 'school_id', m.school_id, 'status', m.status,
               'first_name', split_part(m.full_name, ' ', 1), 'scope_name', s.name, 'client_kind', s.kind)
             order by g.created_at)
        from app.guardianships g
        join app.members m on m.id = g.member_id and m.school_id = g.school_id and m.kind = 'student'
        join app.schools s on s.id = m.school_id
       where g.guardian_account_id = a.id
         and app_private.ward_is_open(g.status, m.status, m.birth_date, s.time_zone)), '[]'::jsonb))
  from app.accounts a
  where a.id = (select auth.uid());
$$;

select app_private.lock_down_functions();
