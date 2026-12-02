-- =============================================================================================
-- D156 · New enum values for the offline counter, in their own migration so 20261206000100 can use them
-- (ALTER TYPE ... ADD VALUE cannot be used in the same transaction that adds it).
--   * deny_reason 'offline_expired'          — a pending offline use older than 24 h (or from the future) is refused.
--   * notification_kind 'offline_invalidated' — "Uso offline recusado" for the store owners and the school admins.
-- =============================================================================================

alter type app.deny_reason add value if not exists 'offline_expired';
alter type app.notification_kind add value if not exists 'offline_invalidated';
