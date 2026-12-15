CREATE TABLE IF NOT EXISTS setup_checklist (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  form_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  completed_steps TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  skipped_steps TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  current_step TEXT NOT NULL DEFAULT 'income'
    CHECK (current_step IN ('income', 'wallets', 'recipients', 'rules', 'review')),
  setup_status TEXT NOT NULL DEFAULT 'incomplete'
    CHECK (setup_status IN ('incomplete', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS setup_checklist_status_idx ON setup_checklist (setup_status);

CREATE TABLE IF NOT EXISTS setup_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  step TEXT NOT NULL CHECK (step IN ('income', 'wallets', 'recipients', 'rules', 'review')),
  action TEXT NOT NULL CHECK (action IN ('saved', 'skipped', 'completed', 'reopened')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS setup_events_user_created_idx ON setup_events (user_id, created_at DESC);
