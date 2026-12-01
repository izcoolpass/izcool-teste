-- =============================================================================================
-- D155 · New notification kinds, in their own migration so 20261204000200 can use them
-- (ALTER TYPE ... ADD VALUE cannot be used in the same transaction that adds it).
--
--   * 'platform_notice' — a "Comunicado" from the super admin (respects the account preference and the weekly cap).
--   * 'system_notice'   — a "Sistema" notice (maintenance, security): always pushed, never counted in the weekly cap.
-- =============================================================================================

alter type app.notification_kind add value if not exists 'platform_notice';
alter type app.notification_kind add value if not exists 'system_notice';
