CREATE TABLE IF NOT EXISTS consumer_withdrawal_declarations (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  contract_scope TEXT NOT NULL CHECK (contract_scope IN ('both','fiiviu_service','provider_service')),
  statement TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'ro',
  declaration_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (declaration_confirmed IN (0,1)),
  submitted_at TEXT NOT NULL,
  confirmation_email_id TEXT,
  admin_notification_email_id TEXT,
  provider_notification_email_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_consumer_withdrawal_booking
  ON consumer_withdrawal_declarations (booking_id, submitted_at);

CREATE INDEX IF NOT EXISTS idx_consumer_withdrawal_email
  ON consumer_withdrawal_declarations (customer_email, submitted_at);
