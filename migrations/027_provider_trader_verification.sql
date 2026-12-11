-- Provider trader verification audit ledger.
-- Provider columns are added idempotently by apply-booking-email-migration.yml,
-- because that workflow runs on every main push. Existing providers default to
-- legacy_unverified; only new registrations are created with status=pending.
CREATE TABLE IF NOT EXISTS provider_verification_events (
  id TEXT PRIMARY KEY,
  provider_ref TEXT NOT NULL REFERENCES providers(provider_ref),
  status TEXT NOT NULL CHECK (status IN ('pending','verified','rejected')),
  note TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_provider_verification_events_provider_ref
  ON provider_verification_events(provider_ref, created_at);
