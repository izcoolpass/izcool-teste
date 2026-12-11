-- D160 (owner, 2026-12-11): a holder's request to free a locked dependent slot tells the institution's
-- coordination/RH. Enum value in its own migration (it cannot be used in the transaction that adds it).

alter type app.notification_kind add value if not exists 'dependent_slot_requested';
