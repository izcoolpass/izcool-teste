-- D166 · Parcerias at the counter: when each attendant last opened the page, for the mark in the counter's menu.
-- No grant: only the counter engine (privileged connection) reads or writes it.
alter table app.partner_staff add column if not exists offers_seen_at timestamptz;
