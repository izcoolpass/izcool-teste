-- =============================================================================================
-- D148 · A person deletes their own account: the erasure reason it is recorded with.
-- Its own file: a new enum value cannot be used in the transaction that adds it.
-- =============================================================================================

alter type app.erasure_reason add value if not exists 'account_deletion';
