CREATE TABLE IF NOT EXISTS booking_capacity_holds (
  booking_id TEXT PRIMARY KEY,
  offer_id INTEGER NOT NULL,
  booking_date TEXT NOT NULL,
  booking_time TEXT NOT NULL,
  guests INTEGER NOT NULL CHECK (guests > 0),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_booking_capacity_holds_slot
  ON booking_capacity_holds (offer_id, booking_date, booking_time, expires_at);
