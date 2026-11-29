-- =============================================================================================
-- D144 / D03 · A minor dependent appears in the holder's profile switch.
--
--   * app.my_session_context gets a fourth list, `dependents`: the APPROVED dependents of the
--     caller's own student or employee card that are still minors on the school calendar day and whose
--     card is active or suspended. Adults open their card with their own login (D134 invite), so they
--     are never listed here. The profile key is the dependent's member id.
--   * `holder_kind` ('student' | 'employee') comes with every dependent card and dependent profile: the offer
--     audience of a dependent follows the holder (D144). It is null for any other card.
--   * Reading the card, benefits, history and the photo flow already work for the holder through
--     app.my_household_member_ids() (it holds pending and approved dependents), so no policy changes.
--   * No new function is callable by sessions: nothing to add to the lock_down_functions allowlist.
-- =============================================================================================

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
               'id', m.id, 'kind', m.kind, 'status', m.status, 'school_id', m.school_id, 'scope_name', s.name, 'client_kind', s.kind,
               'holder_kind', (select hh.kind from app.dependent_links ll join app.members hh on hh.id = ll.holder_member_id where ll.member_id = m.id))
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
         and app_private.ward_is_open(g.status, m.status, m.birth_date, s.time_zone)), '[]'::jsonb),
    'dependents', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', d.id, 'school_id', d.school_id, 'status', d.status,
               'first_name', split_part(d.full_name, ' ', 1), 'scope_name', s.name, 'client_kind', s.kind, 'holder_kind', h.kind)
             order by l.requested_at, d.id)
        from app.dependent_links l
        join app.members h on h.id = l.holder_member_id and h.school_id = l.school_id
                          and h.account_id = a.id and h.kind in ('student', 'employee') and h.status = 'active'
        join app.members d on d.id = l.member_id and d.school_id = l.school_id and d.kind = 'dependent' and d.status in ('active', 'suspended')
        join app.schools s on s.id = l.school_id
       where l.status = 'approved'
         and (now() at time zone s.time_zone)::date < (d.birth_date + interval '18 years')::date), '[]'::jsonb))
  from app.accounts a
  where a.id = (select auth.uid());
$$;

select app_private.lock_down_functions();
