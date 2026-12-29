-- Track whether a recipient was created through legacy Accounts v1 or Accounts v2.
-- Existing connected accounts remain v1 and are never recreated or overwritten.
ALTER TABLE connect_recipients
  ADD COLUMN stripe_api_version TEXT NOT NULL DEFAULT 'v1'
  CHECK (stripe_api_version IN ('v1','v2'));
