-- =============================================================================================
-- D178 · One notice round per card per 7 days after a counter refusal for the photo
--
--   * app.counter_photo_notices: when the card was last notified; the counter claims the row
--     (insert ... on conflict ... where older than 7 days) before sending, so two refusals in a row
--     never send twice. Goes with the card (ON DELETE CASCADE).
--   * No policy and no grant: only privileged code reads or writes it. No SQL function.
-- =============================================================================================

create table if not exists app.counter_photo_notices (
  member_id   uuid primary key references app.members (id) on delete cascade,
  notified_at timestamptz not null default now()
);

alter table app.counter_photo_notices enable row level security;
revoke all on app.counter_photo_notices from public, anon, authenticated;
select app_private.reset_policies('counter_photo_notices');
