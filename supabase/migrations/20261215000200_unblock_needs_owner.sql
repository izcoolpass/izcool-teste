-- =============================================================================================
-- D165 · A blocked store is only reactivated with somebody in charge.
--
-- A closure (D163) may remove the only owner of a blocked store. Same function, same signature and
-- grant: blocked → active now needs an active owner with an active account (hint owner_required).
-- The partner row is locked first, as the conclusion of a closure does, so the two cannot cross.
-- =============================================================================================
create or replace function app.set_partner_status(p_partner_id uuid, p_status app.partner_status, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before app.partner_status;
begin
  if not app.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_status in ('paused', 'blocked') and (p_reason is null or length(btrim(p_reason)) < 3 or length(p_reason) > 280) then
    raise exception 'a reason (3–280 chars) is required' using errcode = 'P0001', hint = 'reason_required';
  end if;
  select status into strict v_before from app.partners where id = p_partner_id for update;
  if v_before = 'blocked' and p_status = 'active' and not exists (
       select 1 from app.role_assignments ra join app.accounts a on a.id = ra.account_id and a.status = 'active'
        where ra.partner_id = p_partner_id and ra.role = 'partner_owner' and ra.status = 'active') then
    raise exception 'a blocked store needs an active owner to come back' using errcode = 'P0001', hint = 'owner_required';
  end if;
  perform set_config('app.partner_status_change', 'allowed', true);
  update app.partners set status = p_status where id = p_partner_id;
  perform set_config('app.partner_status_change', '', true);
  perform app.write_audit('partner.status', 'partner', p_partner_id, null, p_partner_id,
    jsonb_build_object('status', v_before), jsonb_build_object('status', p_status), p_reason);
end;
$$;
