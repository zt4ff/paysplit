ALTER TABLE users ADD COLUMN IF NOT EXISTS email_notifications BOOLEAN NOT NULL DEFAULT TRUE;

-- Written in the same transaction as the event it describes, so an event and
-- its notification commit together. dedupe_key makes a replayed event a no-op.
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('pay_in_received', 'split_completed', 'transfer_failed', 'transfer_returned')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  href TEXT NOT NULL DEFAULT '/transactions',
  dedupe_key TEXT NOT NULL UNIQUE,
  read_at TIMESTAMPTZ,
  -- sending: claimed by a worker. skipped: the user had emails switched off.
  email_status TEXT NOT NULL DEFAULT 'pending' CHECK (email_status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  email_attempts SMALLINT NOT NULL DEFAULT 0,
  email_claimed_at TIMESTAMPTZ,
  email_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_outbox_idx ON notifications (created_at) WHERE email_status IN ('pending', 'sending');
