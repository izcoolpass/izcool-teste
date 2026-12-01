-- =============================================================================================
-- D150, D152, D153 · New notification kinds, in their own migration so the later ones of this round
-- can use them (ALTER TYPE ... ADD VALUE cannot be used in the same transaction that adds it).
--
--   * 'offer_published'  — D150: a store's push-eligible offer went live (inbox + push, weekly cap).
--   * 'nps_request'      — D152: one-tap "would you recommend <store>?" after an approved use.
--   * 'monthly_report'   — D153: the monthly PDF report of the school or the store is ready.
-- =============================================================================================

alter type app.notification_kind add value if not exists 'offer_published';
alter type app.notification_kind add value if not exists 'nps_request';
alter type app.notification_kind add value if not exists 'monthly_report';
