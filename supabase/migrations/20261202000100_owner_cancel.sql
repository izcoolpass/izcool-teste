-- =============================================================================================
-- D147 · The store owner cancels any use of the store (D67 exception)
--
--   * `cancelled_by` names the attendant who cancelled at the counter. A cancellation by the store
--     owner (from "Histórico") leaves it null: the owner is an account, not a partner_staff row, and
--     the audit row `redemption.cancel` names the owner's account in its payload.
--   * So the check now ties `cancelled_at` to the reason only, and `cancelled_by` may only be set on a
--     cancelled row. Same 24 h window and the same quota/stock/courtesy return, enforced in the app's
--     single privileged transaction (no session can update redemptions).
-- =============================================================================================

alter table app.redemptions drop constraint if exists redemptions_cancellation;
alter table app.redemptions add constraint redemptions_cancellation check (
  (status = 'cancelled') = (cancelled_at is not null) and
  (cancelled_by is null or cancelled_at is not null) and
  (cancelled_at is null) = (cancel_reason is null)
);
