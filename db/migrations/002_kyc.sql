CREATE TABLE IF NOT EXISTS kyc_onboarding (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  country_code CHAR(2),
  phone_e164 TEXT,
  profile_status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (profile_status IN ('not_started', 'completed', 'skipped')),
  identity_status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (identity_status IN ('not_started', 'mock_passed', 'skipped')),
  identity_type TEXT,
  liveness_status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (liveness_status IN ('not_started', 'in_progress', 'passed', 'failed', 'skipped', 'incomplete')),
  current_step TEXT NOT NULL DEFAULT 'profile'
    CHECK (current_step IN ('profile', 'identity', 'liveness')),
  kyc_status TEXT NOT NULL DEFAULT 'incomplete'
    CHECK (kyc_status IN ('incomplete', 'in_progress', 'failed', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS kyc_onboarding_status_idx ON kyc_onboarding (kyc_status);

CREATE TABLE IF NOT EXISTS kyc_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  step TEXT NOT NULL CHECK (step IN ('profile', 'identity', 'liveness')),
  status TEXT NOT NULL,
  reason_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS kyc_events_user_created_idx ON kyc_events (user_id, created_at DESC);
