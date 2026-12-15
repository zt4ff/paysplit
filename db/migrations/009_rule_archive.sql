-- Rules that have already split money cannot be deleted (their runs point at them), so removing a rule archives it.
ALTER TABLE split_rules ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
