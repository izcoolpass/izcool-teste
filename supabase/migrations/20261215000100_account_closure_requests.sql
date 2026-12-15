-- =============================================================================================
-- D163 · Encerramentos: the account closure requests of D161 become rows the super admin works on.
--
--   * app.account_closure_requests: who to contact, the message, the status and the internal note.
--     At most one open request per account (partial unique index).
--   * It holds contact data and internal notes: RLS on, no policy and no grant. Only the privileged
--     connection reads or writes it, after the use case checked the person or the super admin.
--   * ON DELETE CASCADE on the account: the contact data goes with the login (LGPD). The proof of what
--     happened stays in app.audit_logs (ids and roles only) and app.consents (contract acceptance).
--   No new function: nothing to add to the lock_down_functions allowlist.
-- =============================================================================================
create table if not exists app.account_closure_requests (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references app.accounts (id) on delete cascade,
  status        text not null default 'new' check (status in ('new', 'in_contact', 'concluded', 'cancelled')),
  contact_name  text not null check (char_length(contact_name) between 1 and 100),
  contact_email text not null check (char_length(contact_email) between 3 and 160),
  contact_phone text check (char_length(contact_phone) <= 20),
  best_time     text check (char_length(best_time) <= 200),
  message       text not null check (char_length(message) between 1 and 1000),
  internal_note text check (char_length(internal_note) <= 2000),
  -- The admin's reason; null when the person withdrew the request (closed_by = account_id).
  close_reason  text check (char_length(close_reason) <= 500),
  closed_by     uuid references app.accounts (id) on delete set null,
  closed_at     timestamptz,
  created_at    timestamptz not null default now(),
  constraint account_closure_requests_closed check ((status in ('concluded', 'cancelled')) = (closed_at is not null))
);
create unique index if not exists account_closure_requests_open_key on app.account_closure_requests (account_id) where closed_at is null;
create index if not exists account_closure_requests_account_idx on app.account_closure_requests (account_id);
create index if not exists account_closure_requests_closed_by_idx on app.account_closure_requests (closed_by) where closed_by is not null;

alter table app.account_closure_requests enable row level security;
revoke all on app.account_closure_requests from public, anon, authenticated;
