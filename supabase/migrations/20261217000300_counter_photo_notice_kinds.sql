-- D178 (owner, 2026-12-17): a counter refusal for the photo tells the person and the institution.
-- Enum values in their own migration (they cannot be used in the transaction that adds them).

alter type app.notification_kind add value if not exists 'photo_needed';
alter type app.notification_kind add value if not exists 'counter_photo_refused';
