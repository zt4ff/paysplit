-- One split run per pay-in: the unique pay_in_id is what stops a pay cycle being split twice.
CREATE TABLE IF NOT EXISTS split_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  pay_in_id UUID NOT NULL UNIQUE REFERENCES pay_ins(id) ON DELETE RESTRICT,
  trigger TEXT NOT NULL CHECK (trigger IN ('pay_in', 'manual')),
  base_amount_kobo BIGINT NOT NULL CHECK (base_amount_kobo > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS split_runs_user_idx ON split_runs (user_id, created_at DESC);

-- One row per rule in a run, with the rule as it was at the time.
CREATE TABLE IF NOT EXISTS split_run_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES split_runs(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  rule_id UUID NOT NULL REFERENCES split_rules(id) ON DELETE RESTRICT,
  rule_name TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('fixed_amount', 'percentage')),
  rule_amount_kobo BIGINT,
  rule_percent_bps INTEGER,
  wallet_id UUID REFERENCES wallets(id) ON DELETE RESTRICT,
  beneficiary_id UUID REFERENCES beneficiaries(id) ON DELETE RESTRICT,
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo >= 0),
  -- pending: money set aside, transfer not confirmed yet. reversed: the bank sent it back.
  status TEXT NOT NULL CHECK (status IN ('completed', 'pending', 'failed', 'reversed', 'skipped')),
  reason TEXT,
  ledger_transaction_id UUID REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
  transfer_reference TEXT UNIQUE,
  provider_transfer_id TEXT,
  fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (fee_kobo >= 0),
  fee_posted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (run_id, rule_id),
  CONSTRAINT split_run_items_one_destination CHECK ((wallet_id IS NULL) <> (beneficiary_id IS NULL))
);
CREATE INDEX IF NOT EXISTS split_run_items_user_status_idx ON split_run_items (user_id, status);
