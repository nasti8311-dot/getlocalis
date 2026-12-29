-- FiiViu Connect marketplace v1 groundwork.
-- Additive only: legacy_connect and fiiviu_fee_20_direct_80 bookings remain unchanged.
-- This migration is not applied automatically; deploy only after test-mode integration
-- and a separate migration review.

CREATE TABLE IF NOT EXISTS connect_recipients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient_kind TEXT NOT NULL CHECK (recipient_kind IN ('provider','partner')),
  recipient_ref TEXT NOT NULL,
  stripe_account_id TEXT UNIQUE,
  business_type TEXT CHECK (business_type IN ('individual','company')),
  onboarding_status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (onboarding_status IN ('not_started','pending','restricted','verified','rejected')),
  charges_enabled INTEGER NOT NULL DEFAULT 0 CHECK (charges_enabled IN (0,1)),
  payouts_enabled INTEGER NOT NULL DEFAULT 0 CHECK (payouts_enabled IN (0,1)),
  details_submitted INTEGER NOT NULL DEFAULT 0 CHECK (details_submitted IN (0,1)),
  requirements_json TEXT,
  last_synced_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(recipient_kind, recipient_ref)
);

CREATE INDEX IF NOT EXISTS idx_connect_recipients_status
  ON connect_recipients(recipient_kind, onboarding_status, payouts_enabled);

CREATE TABLE IF NOT EXISTS marketplace_payment_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id TEXT NOT NULL UNIQUE,
  payment_intent_id TEXT NOT NULL UNIQUE,
  charge_id TEXT,
  currency TEXT NOT NULL,
  gross_amount_cents INTEGER NOT NULL CHECK (gross_amount_cents > 0),
  provider_ref TEXT NOT NULL,
  provider_connect_account_id TEXT,
  provider_amount_cents INTEGER NOT NULL CHECK (provider_amount_cents >= 0),
  partner_ref TEXT,
  partner_connect_account_id TEXT,
  partner_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (partner_amount_cents >= 0),
  fiiviu_amount_cents INTEGER NOT NULL CHECK (fiiviu_amount_cents >= 0),
  stripe_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (stripe_fee_cents >= 0),
  refund_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount_cents >= 0),
  provider_refund_cents INTEGER NOT NULL DEFAULT 0 CHECK (provider_refund_cents >= 0),
  partner_refund_cents INTEGER NOT NULL DEFAULT 0 CHECK (partner_refund_cents >= 0),
  fiiviu_refund_cents INTEGER NOT NULL DEFAULT 0 CHECK (fiiviu_refund_cents >= 0),
  payment_model TEXT NOT NULL DEFAULT 'connect_separate_charges_transfers_v1',
  completion_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (completion_status IN ('pending','completed','disputed','cancelled')),
  payout_status TEXT NOT NULL DEFAULT 'held'
    CHECK (payout_status IN ('held','eligible','batched','partially_transferred','transferred','failed','refunded')),
  dispute_status TEXT NOT NULL DEFAULT 'none'
    CHECK (dispute_status IN ('none','warning','open','won','lost')),
  booking_date TEXT,
  booking_time TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (provider_amount_cents + partner_amount_cents + fiiviu_amount_cents = gross_amount_cents)
);

CREATE INDEX IF NOT EXISTS idx_marketplace_allocations_payout
  ON marketplace_payment_allocations(payout_status, completion_status, booking_date);
CREATE INDEX IF NOT EXISTS idx_marketplace_allocations_provider
  ON marketplace_payment_allocations(provider_ref, payout_status);
CREATE INDEX IF NOT EXISTS idx_marketplace_allocations_partner
  ON marketplace_payment_allocations(partner_ref, payout_status);

CREATE TABLE IF NOT EXISTS marketplace_completion_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id TEXT NOT NULL,
  event_key TEXT NOT NULL UNIQUE,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('provider','admin','system')),
  actor_ref TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('completed','disputed','cancelled')),
  evidence_ref TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_marketplace_completion_booking
  ON marketplace_completion_events(booking_id, created_at);

CREATE TABLE IF NOT EXISTS marketplace_payout_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_key TEXT NOT NULL UNIQUE,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','processing','completed','partially_failed','failed','cancelled')),
  total_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_amount_cents >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS marketplace_payout_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL REFERENCES marketplace_payout_batches(id),
  allocation_id INTEGER NOT NULL REFERENCES marketplace_payment_allocations(id),
  recipient_kind TEXT NOT NULL CHECK (recipient_kind IN ('provider','partner')),
  recipient_ref TEXT NOT NULL,
  destination_account_id TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL,
  transfer_id TEXT UNIQUE,
  reversed_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (reversed_amount_cents >= 0),
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','transferred','failed','reversed')),
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(allocation_id, recipient_kind)
);

CREATE INDEX IF NOT EXISTS idx_marketplace_payout_items_batch
  ON marketplace_payout_items(batch_id, status);
