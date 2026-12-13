-- Capacity limit for provider-created marketplace experiences.
ALTER TABLE experiences ADD COLUMN capacity INTEGER;
CREATE INDEX IF NOT EXISTS idx_experiences_capacity ON experiences(id, capacity);
