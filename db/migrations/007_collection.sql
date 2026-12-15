-- One dedicated salary account per user, reserved at HePaid as a wallet with bank account numbers.
CREATE TABLE IF NOT EXISTS collection_accounts (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL DEFAULT 'hepaid' CHECK (provider = 'hepaid'),
  provider_reference TEXT NOT NULL UNIQUE,
  provider_wallet_id TEXT NOT NULL UNIQUE,
  account_name TEXT NOT NULL,
  -- [{ bankCode, bankName, accountNumber, accountName }]
  bank_accounts JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Every bank transfer that reached a collection account, once. The unique
-- provider movement id is what stops a retried webhook crediting twice.
CREATE TABLE IF NOT EXISTS pay_ins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  provider_movement_id TEXT NOT NULL UNIQUE,
  provider_reference TEXT NOT NULL,
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (fee_kobo >= 0),
  sender_name TEXT,
  sender_bank_code TEXT,
  sender_account_last4 TEXT,
  paid_at TIMESTAMPTZ NOT NULL,
  ledger_transaction_id UUID NOT NULL REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS pay_ins_user_paid_idx ON pay_ins (user_id, paid_at DESC);

CREATE TABLE IF NOT EXISTS webhook_events (
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (provider, event_id)
);
