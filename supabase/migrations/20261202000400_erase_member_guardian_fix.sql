-- =============================================================================================
-- D148 fix · erase_member keeps the D134 guardian rule
--
-- 20261202000300 rebuilt erase_member from an older body and lost one line of the orphan filter: an
-- account that is a live guardian of another student must keep its login. Without it, erasing a holder
-- whose adult dependent is also someone's guardian would delete that login and, by cascade, the
-- guardianship. Same body as 0300 plus that line; sessions still cannot call it.
-- =============================================================================================

create or replace function app_private.erase_member(p_member_id uuid, p_reason app.erasure_reason, p_actor uuid, p_justification text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_member app.members%rowtype;
  v_ids uuid[];
  v_paths text[];
  v_accounts uuid[];
  v_orphans uuid[];
  v_account uuid;
  v_card record;
  v_justification text := nullif(btrim(coalesce(p_justification, '')), '');
begin
  -- Internal guard: a human actor must be an active super admin; no actor means the retention job.
  -- D148: 'account_deletion' is the person erasing their OWN card (checked below, once the row is locked).
  if p_reason = 'account_deletion' then
    if p_actor is null then
      raise exception 'an account deletion names its account' using errcode = 'P0001', hint = 'actor_required';
    end if;
  elsif p_actor is not null and not exists (
       select 1 from app.role_assignments ra
         join app.accounts a on a.id = ra.account_id and a.status = 'active'
        where ra.account_id = p_actor and ra.role = 'super_admin' and ra.status = 'active') then
    raise exception 'only a super admin erases members' using errcode = '42501';
  end if;
  if v_justification is not null and char_length(v_justification) > 500 then
    raise exception 'justification too long' using errcode = 'P0001', hint = 'justification_invalid';
  end if;
  if p_reason = 'data_subject_request' then
    if p_actor is null then
      raise exception 'a data subject request is erased by a person' using errcode = 'P0001', hint = 'actor_required';
    end if;
    if v_justification is null or char_length(v_justification) < 3 then
      raise exception 'a data subject request needs a justification' using errcode = 'P0001', hint = 'justification_invalid';
    end if;
  end if;

  select * into v_member from app.members where id = p_member_id for update;
  if not found then
    raise exception 'member not found' using errcode = 'P0001', hint = 'member_not_found';
  end if;
  if p_reason = 'account_deletion' and v_member.account_id is distinct from p_actor then
    raise exception 'only the card''s own account deletes it' using errcode = '42501';
  end if;
  if p_reason = 'retention' and (
       v_member.status not in ('cancelled', 'graduated', 'dismissed')
       or v_member.closed_at is null
       or v_member.closed_at >= app_private.retention_cutoff(current_date)) then
    raise exception 'retention period is not over' using errcode = 'P0001', hint = 'retention_not_due';
  end if;

  -- The card plus, for a holder, every dependent attached to its slots (any link status).
  select array_agg(x.id order by x.id) into v_ids from (
    select v_member.id as id
    union
    select l.member_id from app.dependent_links l where l.holder_member_id = v_member.id
  ) x;
  perform 1 from app.members where id = any (v_ids) order by id for update;

  -- Files still in the bucket; the app deletes them once this transaction commits.
  select coalesce(array_agg(p.storage_path order by p.storage_path), '{}') into v_paths
    from app.member_photos p where p.member_id = any (v_ids) and p.file_deleted_at is null;

  -- Login accounts behind the erased cards; the ones left with no card and no role go too (below).
  select coalesce(array_agg(distinct m.account_id), '{}') into v_accounts
    from app.members m where m.id = any (v_ids) and m.account_id is not null;

  -- D59: "existed and was erased on <date>". A person erased before, re-registered and erased
  -- again keeps one tombstone per school, refreshed.
  insert into app.member_erasures (school_id, cpf_digest, member_code, kind, reason, erased_by)
  select m.school_id, m.cpf_digest, m.member_code, m.kind, p_reason, p_actor from app.members m where m.id = any (v_ids)
  on conflict (school_id, cpf_digest) do update
     set member_code = excluded.member_code, kind = excluded.kind, reason = excluded.reason,
         erased_by = excluded.erased_by, erased_at = now();

  -- BIZ-6: the history keeps no code that the tombstone could re-link to the person (D58).
  update app.redemptions set member_code = null where member_id = any (v_ids) and member_code is not null;

  -- No PII in the audit: the card id, its kind and the reason.
  for v_card in select m.id, m.school_id, m.kind from app.members m where m.id = any (v_ids) order by m.id loop
    perform app.write_audit('member.erase', 'member', v_card.id, v_card.school_id, null, null,
      jsonb_build_object('kind', v_card.kind, 'reason', p_reason, 'with_holder', v_card.id <> v_member.id), v_justification);
  end loop;

  -- Dependents first: their links hold the holder's slots (RESTRICT). Everything else cascades,
  -- and redemptions.member_id is set null by its FK.
  delete from app.members where id = any (v_ids) and id <> v_member.id;
  delete from app.members where id = v_member.id;

  -- The login account (name and e-mail) of someone left with no card and no role is personal data
  -- too. The app deletes the Auth user after the commit, which cascades to app.accounts. Never the
  -- person who is erasing.
  select coalesce(array_agg(a.id order by a.id), '{}') into v_orphans from unnest(v_accounts) as a(id)
   where a.id is distinct from p_actor
     and not exists (select 1 from app.members m where m.account_id = a.id)
     and not exists (select 1 from app.role_assignments ra where ra.account_id = a.id)
     -- D134: an account that is a live guardian of another student keeps its login.
     and not exists (select 1 from app.guardianships g where g.guardian_account_id = a.id and g.status in ('invited', 'active'));
  foreach v_account in array v_orphans loop
    perform app.write_audit('account.erase', 'account', v_account, null, null, null, jsonb_build_object('reason', p_reason), v_justification);
  end loop;

  return jsonb_build_object('erased', cardinality(v_ids), 'photo_paths', to_jsonb(v_paths), 'account_ids', to_jsonb(v_orphans));
end;
$$;

select app_private.lock_down_functions();
