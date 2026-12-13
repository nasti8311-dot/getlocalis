-- Store provider-submitted content edits separately until an admin approves them.
-- Calendar availability remains in the live columns and can be updated immediately.
ALTER TABLE offers ADD COLUMN pending_changes TEXT;
