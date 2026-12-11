-- =============================================================================================
-- D145 (owner validation 2026-12-11) · A notice about one card belongs to that card's profile
--
--   * app.notifications.member_id: the card a notice is about (photo, correction, card status). The inbox
--     and the bell of a profile show the account's notices (member_id null) plus that card's own; a guardian's
--     ward or a holder's minor dependent shows the card's notices and the account's notices only from the day
--     the link began. Before this, a new dependent profile opened on the holder's whole old inbox.
--   * ON DELETE CASCADE: a notice about a card goes with the card (LGPD deletion, D100), like the account's.
--   * app_private.notify_card (the only writer of card notices, called by the D145 triggers) fills it.
--     No new session-callable function: lock_down_functions is untouched.
--   * Old rows stay account-level (member_id null): they keep showing where they showed before.
-- =============================================================================================

alter table app.notifications add column if not exists member_id uuid references app.members (id) on delete cascade;
create index if not exists notifications_member_idx on app.notifications (member_id) where member_id is not null;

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
  insert into app.notifications (account_id, school_id, member_id, kind, title, body, deep_link)
  select r.account_id, v_school, p_member_id, p_kind,
         case when r.own then left(p_title, 120) else left('Carteirinha de ' || v_first || ': ' || p_title, 120) end,
         left(p_body, 500), p_link
    from app_private.card_recipients(p_member_id) r;
end;
$$;
revoke execute on function app_private.notify_card(uuid, app.notification_kind, text, text, text) from public, anon, authenticated;
