-- Web Push subscriptions and idempotent delivery tracking for provider devices.
CREATE TABLE IF NOT EXISTS provider_push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_ref TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_success_at TEXT,
  last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_provider_push_subscriptions_provider
  ON provider_push_subscriptions(provider_ref);

CREATE TABLE IF NOT EXISTS provider_push_notifications (
  booking_id TEXT NOT NULL,
  subscription_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'sending',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at TEXT,
  last_error TEXT,
  PRIMARY KEY (booking_id, subscription_id),
  FOREIGN KEY (subscription_id) REFERENCES provider_push_subscriptions(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_provider_push_notifications_status
  ON provider_push_notifications(status, updated_at);
