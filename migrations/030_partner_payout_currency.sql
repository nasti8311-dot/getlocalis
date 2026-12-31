-- Affiliate commissions are earned in the currency of each booking.
-- Keep payout balances and manual payout records separated by currency.
-- Legacy admin payout entry was EUR-denominated; reconcile historical rows
-- manually if any were actually paid in RON before applying this migration.
ALTER TABLE partner_payouts
  ADD COLUMN currency TEXT NOT NULL DEFAULT 'EUR'
  CHECK (currency IN ('RON', 'EUR'));

CREATE INDEX IF NOT EXISTS idx_partner_payouts_partner_currency
  ON partner_payouts(partner_ref, currency, status);
