CREATE TABLE IF NOT EXISTS wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  category TEXT NOT NULL,
  accent_color TEXT NOT NULL,
  target_kobo BIGINT CHECK (target_kobo IS NULL OR target_kobo > 0),
  from_setup BOOLEAN NOT NULL DEFAULT FALSE,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS wallets_user_idx ON wallets (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS wallets_setup_unique ON wallets (user_id) WHERE from_setup;

CREATE TABLE IF NOT EXISTS beneficiaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  bank_name TEXT NOT NULL,
  account_name TEXT NOT NULL,
  account_number_last4 CHAR(4) NOT NULL CHECK (account_number_last4 ~ '^[0-9]{4}$'),
  account_number_encrypted TEXT,
  category TEXT NOT NULL,
  narration TEXT NOT NULL DEFAULT '',
  from_setup BOOLEAN NOT NULL DEFAULT FALSE,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS beneficiaries_user_idx ON beneficiaries (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS beneficiaries_setup_unique ON beneficiaries (user_id) WHERE from_setup;

CREATE TABLE IF NOT EXISTS split_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  priority INTEGER NOT NULL CHECK (priority BETWEEN 1 AND 1000),
  wallet_id UUID REFERENCES wallets(id) ON DELETE RESTRICT,
  beneficiary_id UUID REFERENCES beneficiaries(id) ON DELETE RESTRICT,
  method TEXT NOT NULL CHECK (method IN ('fixed_amount', 'percentage')),
  amount_kobo BIGINT,
  percent_bps INTEGER,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  from_setup BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT split_rules_one_destination CHECK ((wallet_id IS NULL) <> (beneficiary_id IS NULL)),
  CONSTRAINT split_rules_value CHECK (
    (method = 'fixed_amount' AND amount_kobo > 0 AND percent_bps IS NULL)
    OR (method = 'percentage' AND percent_bps BETWEEN 0 AND 10000 AND amount_kobo IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS split_rules_user_idx ON split_rules (user_id, priority);
CREATE UNIQUE INDEX IF NOT EXISTS split_rules_setup_unique ON split_rules (user_id) WHERE from_setup;

-- Balances are signed kobo. User-owned accounts can never go below zero; the
-- two system accounts mirror the outside world and absorb the opposite sign,
-- so the balances of all accounts always sum to zero.
CREATE TABLE IF NOT EXISTS ledger_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('collection', 'wallet', 'external_funding', 'external_payout')),
  wallet_id UUID UNIQUE REFERENCES wallets(id) ON DELETE RESTRICT,
  currency CHAR(3) NOT NULL DEFAULT 'NGN',
  balance_kobo BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ledger_accounts_owner CHECK ((kind IN ('external_funding', 'external_payout')) = (user_id IS NULL)),
  CONSTRAINT ledger_accounts_wallet CHECK ((kind = 'wallet') = (wallet_id IS NOT NULL)),
  CONSTRAINT ledger_accounts_no_overdraft CHECK (user_id IS NULL OR balance_kobo >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_accounts_collection_unique ON ledger_accounts (user_id) WHERE kind = 'collection';
CREATE UNIQUE INDEX IF NOT EXISTS ledger_accounts_system_unique ON ledger_accounts (kind) WHERE user_id IS NULL;
INSERT INTO ledger_accounts (kind) VALUES ('external_funding'), ('external_payout') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS ledger_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('pay_in', 'wallet_allocation', 'wallet_withdrawal', 'payout', 'payout_reversal')),
  idempotency_key TEXT NOT NULL UNIQUE,
  fingerprint CHAR(64) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ledger_transactions_user_idx ON ledger_transactions (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transaction_id UUID NOT NULL REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
  account_id UUID NOT NULL REFERENCES ledger_accounts(id) ON DELETE RESTRICT,
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo <> 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ledger_entries_transaction_idx ON ledger_entries (transaction_id);
CREATE INDEX IF NOT EXISTS ledger_entries_account_idx ON ledger_entries (account_id, id);

CREATE OR REPLACE FUNCTION ledger_apply_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE ledger_accounts SET balance_kobo = balance_kobo + NEW.amount_kobo WHERE id = NEW.account_id;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS ledger_entries_apply ON ledger_entries;
CREATE TRIGGER ledger_entries_apply AFTER INSERT ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_apply_entry();

CREATE OR REPLACE FUNCTION ledger_assert_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_id UUID := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
  total NUMERIC;
  entry_count INTEGER;
BEGIN
  SELECT COALESCE(SUM(e.amount_kobo), 0), COUNT(*) INTO total, entry_count
  FROM ledger_entries e WHERE e.transaction_id = target_id;
  IF entry_count < 2 OR total <> 0 THEN
    RAISE EXCEPTION 'ledger transaction % is not balanced', target_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;
DROP TRIGGER IF EXISTS ledger_entries_balanced ON ledger_entries;
CREATE CONSTRAINT TRIGGER ledger_entries_balanced AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_assert_balanced('transaction_id');
DROP TRIGGER IF EXISTS ledger_transactions_balanced ON ledger_transactions;
CREATE CONSTRAINT TRIGGER ledger_transactions_balanced AFTER INSERT ON ledger_transactions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_assert_balanced('id');

CREATE OR REPLACE FUNCTION ledger_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END
$$;
DROP TRIGGER IF EXISTS ledger_entries_immutable ON ledger_entries;
CREATE TRIGGER ledger_entries_immutable BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_reject_change();
DROP TRIGGER IF EXISTS ledger_transactions_immutable ON ledger_transactions;
CREATE TRIGGER ledger_transactions_immutable BEFORE UPDATE OR DELETE ON ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION ledger_reject_change();
