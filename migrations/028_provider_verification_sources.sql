-- Structured public sources linked to each provider verification decision.
-- Store source metadata only; never upload identity documents or private evidence here.
CREATE TABLE IF NOT EXISTS provider_verification_sources (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES provider_verification_events(id),
  provider_ref TEXT NOT NULL REFERENCES providers(provider_ref),
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_provider_verification_sources_provider_ref
  ON provider_verification_sources(provider_ref, checked_at DESC);
CREATE INDEX IF NOT EXISTS idx_provider_verification_sources_event_id
  ON provider_verification_sources(event_id);
