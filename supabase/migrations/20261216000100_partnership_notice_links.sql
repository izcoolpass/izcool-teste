-- D171: the partnership notices point to the new addresses. Same function as 20261211000200; only the two
-- links changed. Notices already stored keep the old links, which the app redirects.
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
    v_link := '/instituicao/parceiros';
  else
    -- The school (or the platform) changed it: the store's owner accounts are told.
    select array_agg(distinct ra.account_id) into v_accounts
      from app.role_assignments ra join app.accounts a on a.id = ra.account_id and a.status = 'active'
     where ra.role = 'partner_owner' and ra.status = 'active' and ra.partner_id = new.partner_id;
    v_link := '/parceiro/instituicoes';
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
