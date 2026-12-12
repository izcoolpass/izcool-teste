-- Validation round of 2026-12-11: notice kinds used by D142 (partnership paused, resumed or ended, told to
-- the store) and D160 (a dependent removed, a request to free a locked slot decided). Enum values in their
-- own migration: a value added inside a transaction cannot be used by that same transaction.

alter type app.notification_kind add value if not exists 'partnership_changed';
alter type app.notification_kind add value if not exists 'dependent_removed';
alter type app.notification_kind add value if not exists 'dependent_slot_decided';
