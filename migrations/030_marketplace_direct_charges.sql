-- Direct-charge ledger and cancellation state for the new FiiViu model.
-- Additive only; do not apply to production until the complete integration is reviewed.
-- Direct-charge PaymentIntents and Charges live on the provider's connected account.
CREATE TABLE IF NOT EXISTS marketplace_direct_charge_bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id TEXT NOT NULL UNIQUE,
  payment_intent_id TEXT NOT NULL UNIQUE,
  charge_id TEXT,
  provider_ref TEXT NOT NULL,
  provider_connect_account_id TEXT NOT NULL,
  partner_ref TEXT,
  partner_connect_account_id TEXT,
  currency TEXT NOT NULL,
  gross_amount_cents INTEGER NOT NULL CHECK (gross_amount_cents >= 50),
  provider_amount_cents INTEGER NOT NULL CHECK (provider_amount_cents >= 0),
  fiiviu_application_fee_cents INTEGER NOT NULL CHECK (fiiviu_application_fee_cents >= 0),
  partner_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (partner_amount_cents >= 0),
  stripe_processing_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (stripe_processing_fee_cents >= 0),
  partner_transfer_id TEXT,
  partner_transfer_reversed_cents INTEGER NOT NULL DEFAULT 0 CHECK (partner_transfer_reversed_cents >= 0),
  refunded_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (refunded_amount_cents >= 0),
  application_fee_refunded_cents INTEGER NOT NULL DEFAULT 0 CHECK (application_fee_refunded_cents >= 0),
  provider_refund_cents INTEGER NOT NULL DEFAULT 0 CHECK (provider_refund_cents >= 0),
  partner_refund_cents INTEGER NOT NULL DEFAULT 0 CHECK (partner_refund_cents >= 0),
  fiiviu_refund_cents INTEGER NOT NULL DEFAULT 0 CHECK (fiiviu_refund_cents >= 0),
  booking_date TEXT NOT NULL,
  booking_time TEXT NOT NULL,
  booking_timezone TEXT NOT NULL DEFAULT 'Europe/Bucharest',
  cancellation_cutoff_at TEXT NOT NULL,
  cancellation_requested_at TEXT,
  refund_id TEXT,
  refund_status TEXT NOT NULL DEFAULT 'none'
    CHECK (refund_status IN ('none','requested','pending','succeeded','failed','reconciliation_required')),
  payment_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending','paid','refund_pending','partially_refunded','refunded','disputed','failed')),
  dispute_id TEXT,
  dispute_status TEXT NOT NULL DEFAULT 'none'
    CHECK (dispute_status IN ('none','open','won','lost')),
  disputed_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (disputed_amount_cents >= 0),
  partner_transfer_status TEXT NOT NULL DEFAULT 'not_required'
    CHECK (partner_transfer_status IN ('not_required','pending','pending_completion','transferred','reversal_pending','reversed','failed','reconciliation_required')),
  payment_model TEXT NOT NULL DEFAULT 'connect_direct_charge_v1',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (provider_amount_cents + fiiviu_application_fee_cents = gross_amount_cents),
  CHECK (partner_amount_cents <= fiiviu_application_fee_cents),
  CHECK (refunded_amount_cents <= gross_amount_cents),
  CHECK (application_fee_refunded_cents <= fiiviu_application_fee_cents)
);

CREATE INDEX IF NOT EXISTS idx_direct_charge_provider
  ON marketplace_direct_charge_bookings(provider_ref, payment_status);
CREATE INDEX IF NOT EXISTS idx_direct_charge_partner
  ON marketplace_direct_charge_bookings(partner_ref, partner_transfer_status);
CREATE INDEX IF NOT EXISTS idx_direct_charge_cutoff
  ON marketplace_direct_charge_bookings(cancellation_cutoff_at, payment_status);


-- Keep new provider Merchant accounts separate from legacy Recipient accounts.
-- Existing provider Recipient IDs remain available for historical settlement flows.
CREATE TABLE IF NOT EXISTS marketplace_provider_merchants (
  provider_ref TEXT PRIMARY KEY,
  stripe_account_id TEXT NOT NULL UNIQUE,
  stripe_api_version TEXT NOT NULL DEFAULT 'v2',
  onboarding_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (onboarding_status IN ('pending','verified','restricted')),
  card_payments_enabled INTEGER NOT NULL DEFAULT 0 CHECK (card_payments_enabled IN (0,1)),
  requirements_json TEXT NOT NULL DEFAULT '{}',
  last_synced_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_provider_merchants_status
  ON marketplace_provider_merchants(onboarding_status, card_payments_enabled);
