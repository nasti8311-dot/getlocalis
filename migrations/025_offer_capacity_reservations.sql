CREATE TABLE IF NOT EXISTS offer_capacity_reservations (
  booking_id TEXT PRIMARY KEY,
  payment_intent_id TEXT,
  offer_id INTEGER NOT NULL,
  booking_date TEXT NOT NULL,
  booking_time TEXT NOT NULL,
  guests INTEGER NOT NULL CHECK (guests > 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','consumed','released','manual_review')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_offer_capacity_reservations_slot
  ON offer_capacity_reservations (offer_id, booking_date, booking_time, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_offer_capacity_reservations_payment_intent
  ON offer_capacity_reservations (payment_intent_id);
