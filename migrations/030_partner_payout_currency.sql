-- Affiliate commissions are earned in the currency of each booking.
-- Keep payout balances and manual payout records separated by currency.
ALTER TABLE partner_payouts
  ADD COLUMN currency TEXT NOT NULL DEFAULT 'RON'
  CHECK (currency IN ('RON', 'EUR'));

CREATE INDEX IF NOT EXISTS idx_partner_payouts_partner_currency
  ON partner_payouts(partner_ref, currency, status);
