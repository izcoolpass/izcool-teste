-- D181: notices to the people who administer a network. Enum values in their own migration (they cannot be
-- used in the transaction that adds them).

alter type app.notification_kind add value if not exists 'network_unit_status';
alter type app.notification_kind add value if not exists 'network_capacity';
alter type app.notification_kind add value if not exists 'network_monthly_summary';
