import { createHash } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";

export type LedgerTransactionKind = "pay_in" | "wallet_allocation" | "wallet_withdrawal" | "payout" | "payout_reversal";
export type LedgerEntryInput = { accountId: string; amountKobo: bigint };
export type LedgerTransactionInput = {
  userId: string;
  kind: LedgerTransactionKind;
  /** Unique per real-world event; posting the same key again returns the first transaction. */
  idempotencyKey: string;
  description?: string;
  metadata?: Record<string, string | number | boolean | null>;
  entries: LedgerEntryInput[];
};
export type LedgerErrorCode = "unbalanced" | "invalid_entry" | "insufficient_funds" | "idempotency_mismatch";

export class LedgerError extends Error {
  code: LedgerErrorCode;
  constructor(code: LedgerErrorCode, message: string) {
    super(message);
    this.name = "LedgerError";
    this.code = code;
  }
}

function fingerprint(input: LedgerTransactionInput, entries: LedgerEntryInput[]) {
  const payload = [input.userId, input.kind, entries.map((entry) => [entry.accountId, entry.amountKobo.toString()])];
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

/**
 * Posts one balanced double-entry transaction inside the caller's database
 * transaction. The database enforces the same rules (entries sum to zero, no
 * user account below zero, rows are append-only); the checks here only give
 * clearer errors.
 */
export async function postLedgerTransaction(transaction: TransactionSql, input: LedgerTransactionInput): Promise<{ id: string; replayed: boolean }> {
  const zero = BigInt(0);
  if (!input.idempotencyKey.trim()) throw new LedgerError("invalid_entry", "An idempotency key is required.");
  if (input.entries.length < 2 || input.entries.some((entry) => entry.amountKobo === zero)) {
    throw new LedgerError("invalid_entry", "A transaction needs at least two non-zero entries.");
  }
  if (input.entries.reduce((sum, entry) => sum + entry.amountKobo, zero) !== zero) {
    throw new LedgerError("unbalanced", "Ledger entries must sum to zero.");
  }
  // A fixed account order keeps concurrent postings from deadlocking on balance rows.
  const entries = [...input.entries].sort((a, b) => a.accountId.localeCompare(b.accountId) || (a.amountKobo < b.amountKobo ? -1 : a.amountKobo > b.amountKobo ? 1 : 0));
  const requestFingerprint = fingerprint(input, entries);

  try {
    // The savepoint removes the transaction row too when an entry is refused.
    return await transaction.savepoint(async (savepoint) => {
      const [created] = await savepoint<{ id: string }[]>`
        INSERT INTO ledger_transactions (user_id, kind, idempotency_key, fingerprint, description, metadata)
        VALUES (${input.userId}, ${input.kind}, ${input.idempotencyKey}, ${requestFingerprint}, ${input.description ?? ""}, ${JSON.stringify(input.metadata ?? {})}::text::jsonb)
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id
      `;
      if (!created) {
        const [existing] = await savepoint<{ id: string; fingerprint: string }[]>`
          SELECT id, fingerprint FROM ledger_transactions WHERE idempotency_key = ${input.idempotencyKey}
        `;
        if (!existing || existing.fingerprint !== requestFingerprint) {
          throw new LedgerError("idempotency_mismatch", "This idempotency key was already used for a different transaction.");
        }
        return { id: existing.id, replayed: true };
      }
      for (const entry of entries) {
        await savepoint`
          INSERT INTO ledger_entries (transaction_id, account_id, amount_kobo)
          VALUES (${created.id}, ${entry.accountId}, ${entry.amountKobo.toString()}::bigint)
        `;
      }
      return { id: created.id, replayed: false };
    });
  } catch (error) {
    if ((error as { constraint_name?: string }).constraint_name === "ledger_accounts_no_overdraft") {
      throw new LedgerError("insufficient_funds", "The account does not have enough money for this transaction.");
    }
    throw error;
  }
}

export async function postLedgerTransactionNow(sql: Sql, input: LedgerTransactionInput) {
  return sql.begin((transaction) => postLedgerTransaction(transaction, input));
}

export async function systemLedgerAccountId(sql: Sql | TransactionSql, kind: "external_funding" | "external_payout") {
  const [account] = await sql<{ id: string }[]>`SELECT id FROM ledger_accounts WHERE kind = ${kind} AND user_id IS NULL`;
  if (!account) throw new Error(`Missing ${kind} ledger account; run the database migrations.`);
  return account.id;
}
