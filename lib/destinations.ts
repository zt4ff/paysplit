import type { Sql } from "postgres";
import { decryptAccountNumber, encryptAccountNumber } from "./field-crypto.ts";
import { HepaidError } from "./hepaid.ts";
import { LedgerError, postLedgerTransaction } from "./ledger.ts";
import { nairaToKobo } from "./money.ts";
import { BANK_CODES, SETUP_ACCENT_COLORS, SETUP_BANKS, SETUP_CATEGORIES } from "./setup-config.ts";

/** The bank's name enquiry; injected so tests can stand in for the bank. */
export type NameEnquiry = (bankCode: string, accountNumber: string) => Promise<{ accountName: string }>;

/** A problem the user can fix; the message is shown to them as is. */
export class DestinationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

type Body = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const oneOf = (value: unknown, allowed: readonly string[]) => typeof value === "string" && allowed.includes(value);

function walletFields(body: Body) {
  const name = text(body.name);
  if (name.length < 2 || name.length > 80) throw new DestinationError("Enter a wallet name between 2 and 80 characters.");
  if (!oneOf(body.category, SETUP_CATEGORIES)) throw new DestinationError("Choose a wallet category.");
  if (!oneOf(body.accentColor, SETUP_ACCENT_COLORS)) throw new DestinationError("Choose an accent color.");
  let targetKobo: string | null = null;
  if (body.targetAmount !== null && body.targetAmount !== undefined) {
    try {
      const kobo = nairaToKobo(Number(body.targetAmount));
      if (kobo <= BigInt(0)) throw new RangeError();
      targetKobo = kobo.toString();
    } catch {
      throw new DestinationError("Enter a target amount above zero with at most two decimal places, or choose no target.");
    }
  }
  return { name, category: body.category as string, accentColor: body.accentColor as string, targetKobo };
}

export async function createWallet(sql: Sql, userId: string, body: Body) {
  const fields = walletFields(body);
  return sql.begin(async (transaction) => {
    const [{ count }] = await transaction<{ count: number }[]>`SELECT COUNT(*)::int AS count FROM wallets WHERE user_id = ${userId} AND archived_at IS NULL`;
    if (count >= 20) throw new DestinationError("You can have up to 20 wallets.");
    const [wallet] = await transaction<{ id: string }[]>`
      INSERT INTO wallets (user_id, name, category, accent_color, target_kobo)
      VALUES (${userId}, ${fields.name}, ${fields.category}, ${fields.accentColor}, ${fields.targetKobo}::bigint) RETURNING id
    `;
    await transaction`INSERT INTO ledger_accounts (user_id, kind, wallet_id) VALUES (${userId}, 'wallet', ${wallet.id})`;
    return wallet.id;
  });
}

export async function updateWallet(sql: Sql, userId: string, walletId: string, body: Body) {
  const fields = walletFields(body);
  const rows = await sql`
    UPDATE wallets SET name = ${fields.name}, category = ${fields.category}, accent_color = ${fields.accentColor}, target_kobo = ${fields.targetKobo}::bigint, updated_at = NOW()
    WHERE id = ${walletId} AND user_id = ${userId} AND archived_at IS NULL RETURNING id
  `;
  if (!rows.length) throw new DestinationError("That wallet no longer exists.", 404);
}

/** Moves money from a wallet back to the salary account. The key makes a repeated request move it once. */
export async function withdrawFromWallet(sql: Sql, userId: string, walletId: string, body: Body) {
  const requestId = text(body.requestId);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(requestId)) throw new DestinationError("That request is not valid.");
  let amount: bigint;
  try {
    amount = nairaToKobo(Number(body.amount));
  } catch {
    throw new DestinationError("Enter an amount with at most two decimal places.");
  }
  if (amount <= BigInt(0)) throw new DestinationError("Enter an amount above zero.");
  try {
    await sql.begin(async (transaction) => {
      const [wallet] = await transaction<{ id: string; name: string }[]>`
        SELECT a.id, w.name FROM ledger_accounts a JOIN wallets w ON w.id = a.wallet_id WHERE w.id = ${walletId} AND w.user_id = ${userId}
      `;
      const [collection] = await transaction<{ id: string }[]>`SELECT id FROM ledger_accounts WHERE user_id = ${userId} AND kind = 'collection'`;
      if (!wallet || !collection) throw new DestinationError("That wallet no longer exists.", 404);
      await postLedgerTransaction(transaction, {
        userId,
        kind: "wallet_withdrawal",
        idempotencyKey: `wallet-withdrawal:${walletId}:${requestId}`,
        description: `Moved from ${wallet.name} to salary account`,
        metadata: { walletId },
        entries: [{ accountId: wallet.id, amountKobo: -amount }, { accountId: collection.id, amountKobo: amount }],
      });
    });
  } catch (error) {
    if (error instanceof LedgerError && error.code === "insufficient_funds") throw new DestinationError("The wallet does not hold that much.");
    if (error instanceof LedgerError && error.code === "idempotency_mismatch") throw new DestinationError("That request was already used. Please try again.", 409);
    throw error;
  }
}

/** Removing hides the destination and switches off its rules; its history stays. */
export async function archiveWallet(sql: Sql, userId: string, walletId: string) {
  await sql.begin(async (transaction) => {
    const [wallet] = await transaction<{ balance_kobo: string }[]>`
      SELECT a.balance_kobo FROM wallets w JOIN ledger_accounts a ON a.wallet_id = w.id
      WHERE w.id = ${walletId} AND w.user_id = ${userId} AND w.archived_at IS NULL FOR UPDATE OF a
    `;
    if (!wallet) throw new DestinationError("That wallet no longer exists.", 404);
    if (BigInt(wallet.balance_kobo) > BigInt(0)) throw new DestinationError("Move the wallet's money back to your salary account before removing it.", 409);
    await transaction`UPDATE split_rules SET active = FALSE, updated_at = NOW() WHERE wallet_id = ${walletId} AND user_id = ${userId}`;
    await transaction`UPDATE wallets SET archived_at = NOW(), from_setup = FALSE, updated_at = NOW() WHERE id = ${walletId}`;
  });
}

function beneficiaryFields(body: Body) {
  if (!oneOf(body.bankName, SETUP_BANKS)) throw new DestinationError("Choose a supported bank.");
  if (!oneOf(body.category, SETUP_CATEGORIES)) throw new DestinationError("Choose a category.");
  const narration = text(body.narration);
  if (narration.length > 100) throw new DestinationError("Keep the payment narration under 100 characters.");
  const accountNumber = text(body.accountNumber);
  if (accountNumber && !/^\d{10}$/.test(accountNumber)) throw new DestinationError("Enter a valid 10-digit account number.");
  return { bankName: body.bankName as string, category: body.category as string, narration, accountNumber };
}

/** Name enquiry: the name the bank holds for the account, so the user can check it before saving. */
export async function resolveBeneficiaryName(enquiry: NameEnquiry, bankName: unknown, accountNumber: unknown) {
  if (!oneOf(bankName, SETUP_BANKS)) throw new DestinationError("Choose a supported bank.");
  if (typeof accountNumber !== "string" || !/^\d{10}$/.test(accountNumber)) throw new DestinationError("Enter a valid 10-digit account number.");
  try {
    const { accountName } = await enquiry(BANK_CODES[bankName as string], accountNumber);
    return accountName;
  } catch (error) {
    if (error instanceof HepaidError && error.code === "invalid_recipient") throw new DestinationError("The bank could not find that account. Check the bank and account number.", 422);
    throw new DestinationError("We could not reach the bank to check that account. Please try again.", 502);
  }
}

export async function createBeneficiary(sql: Sql, enquiry: NameEnquiry, userId: string, body: Body) {
  const fields = beneficiaryFields(body);
  if (!fields.accountNumber) throw new DestinationError("Enter a valid 10-digit account number.");
  const accountName = await resolveBeneficiaryName(enquiry, fields.bankName, fields.accountNumber);
  return sql.begin(async (transaction) => {
    const [{ count }] = await transaction<{ count: number }[]>`SELECT COUNT(*)::int AS count FROM beneficiaries WHERE user_id = ${userId} AND archived_at IS NULL`;
    if (count >= 50) throw new DestinationError("You can have up to 50 beneficiaries.");
    const [row] = await transaction<{ id: string }[]>`
      INSERT INTO beneficiaries (user_id, bank_name, account_name, account_number_last4, account_number_encrypted, category, narration)
      VALUES (${userId}, ${fields.bankName}, ${accountName}, ${fields.accountNumber.slice(-4)}, ${encryptAccountNumber(fields.accountNumber)}, ${fields.category}, ${fields.narration})
      RETURNING id
    `;
    return row.id;
  });
}

export async function updateBeneficiary(sql: Sql, enquiry: NameEnquiry, userId: string, beneficiaryId: string, body: Body) {
  const fields = beneficiaryFields(body);
  const [existing] = await sql<{ bank_name: string }[]>`SELECT bank_name FROM beneficiaries WHERE id = ${beneficiaryId} AND user_id = ${userId} AND archived_at IS NULL`;
  if (!existing) throw new DestinationError("That beneficiary no longer exists.", 404);
  if (!fields.accountNumber) {
    if (existing.bank_name !== fields.bankName) throw new DestinationError("Enter the account number again to change the bank.");
    await sql`UPDATE beneficiaries SET category = ${fields.category}, narration = ${fields.narration}, updated_at = NOW() WHERE id = ${beneficiaryId} AND user_id = ${userId}`;
    return;
  }
  const accountName = await resolveBeneficiaryName(enquiry, fields.bankName, fields.accountNumber);
  await sql`
    UPDATE beneficiaries SET bank_name = ${fields.bankName}, account_name = ${accountName}, account_number_last4 = ${fields.accountNumber.slice(-4)},
      account_number_encrypted = ${encryptAccountNumber(fields.accountNumber)}, category = ${fields.category}, narration = ${fields.narration}, updated_at = NOW()
    WHERE id = ${beneficiaryId} AND user_id = ${userId}
  `;
}

export async function archiveBeneficiary(sql: Sql, userId: string, beneficiaryId: string) {
  await sql.begin(async (transaction) => {
    const rows = await transaction`
      UPDATE beneficiaries SET archived_at = NOW(), from_setup = FALSE, updated_at = NOW() WHERE id = ${beneficiaryId} AND user_id = ${userId} AND archived_at IS NULL RETURNING id
    `;
    if (!rows.length) throw new DestinationError("That beneficiary no longer exists.", 404);
    await transaction`UPDATE split_rules SET active = FALSE, updated_at = NOW() WHERE beneficiary_id = ${beneficiaryId} AND user_id = ${userId}`;
  });
}

type RuleRow = { id: string; name: string; method: "fixed_amount" | "percentage"; amount_kobo: string | null; percent_bps: number | null; active: boolean; updated_at: Date; wallet_id: string | null; beneficiary_id: string | null };
const ruleSummary = (rule: RuleRow | undefined) => rule
  ? { id: rule.id, name: rule.name, method: rule.method, amountKobo: rule.amount_kobo === null ? null : String(rule.amount_kobo), percentBps: rule.percent_bps, active: rule.active, updatedAt: rule.updated_at }
  : null;

async function rulesFor(sql: Sql, userId: string) {
  // The highest-priority rule for each destination, active ones first.
  return sql<RuleRow[]>`
    SELECT id, name, method, amount_kobo, percent_bps, active, updated_at, wallet_id, beneficiary_id
    FROM split_rules WHERE user_id = ${userId} AND archived_at IS NULL ORDER BY active DESC, priority, created_at
  `;
}

export async function listDestinations(sql: Sql, userId: string) {
  const [wallets, beneficiaries, rules] = await Promise.all([
    sql<{ id: string; name: string; category: string; accent_color: string; target_kobo: string | null; balance_kobo: string; created_at: Date }[]>`
      SELECT w.id, w.name, w.category, w.accent_color, w.target_kobo, a.balance_kobo, w.created_at
      FROM wallets w JOIN ledger_accounts a ON a.wallet_id = w.id
      WHERE w.user_id = ${userId} AND w.archived_at IS NULL ORDER BY w.created_at
    `,
    sql<{ id: string; bank_name: string; account_name: string; account_number_last4: string; category: string; narration: string; payable: boolean }[]>`
      SELECT id, bank_name, account_name, account_number_last4, category, narration, account_number_encrypted IS NOT NULL AS payable
      FROM beneficiaries WHERE user_id = ${userId} AND archived_at IS NULL ORDER BY created_at
    `,
    rulesFor(sql, userId),
  ]);
  return {
    wallets: wallets.map((wallet) => ({
      id: wallet.id, name: wallet.name, category: wallet.category, accentColor: wallet.accent_color,
      targetKobo: wallet.target_kobo === null ? null : String(wallet.target_kobo), balanceKobo: String(wallet.balance_kobo), createdAt: wallet.created_at,
      rule: ruleSummary(rules.find((rule) => rule.wallet_id === wallet.id)),
    })),
    beneficiaries: beneficiaries.map((beneficiary) => ({
      id: beneficiary.id, bankName: beneficiary.bank_name, accountName: beneficiary.account_name, maskedAccountNumber: `*****${beneficiary.account_number_last4}`,
      category: beneficiary.category, narration: beneficiary.narration, payable: beneficiary.payable,
      rule: ruleSummary(rules.find((rule) => rule.beneficiary_id === beneficiary.id)),
    })),
  };
}

export async function walletDetail(sql: Sql, userId: string, walletId: string) {
  const [wallet] = await sql<{ id: string; name: string; category: string; accent_color: string; target_kobo: string | null; balance_kobo: string; created_at: Date; account_id: string }[]>`
    SELECT w.id, w.name, w.category, w.accent_color, w.target_kobo, a.balance_kobo, w.created_at, a.id AS account_id
    FROM wallets w JOIN ledger_accounts a ON a.wallet_id = w.id
    WHERE w.id = ${walletId} AND w.user_id = ${userId} AND w.archived_at IS NULL
  `;
  if (!wallet) return null;
  const [rules, history] = await Promise.all([
    rulesFor(sql, userId),
    sql<{ id: string; kind: string; description: string; amount_kobo: string; created_at: Date }[]>`
      SELECT t.id, t.kind, t.description, e.amount_kobo, t.created_at
      FROM ledger_entries e JOIN ledger_transactions t ON t.id = e.transaction_id
      WHERE e.account_id = ${wallet.account_id} ORDER BY e.id DESC LIMIT 50
    `,
  ]);
  return {
    id: wallet.id, name: wallet.name, category: wallet.category, accentColor: wallet.accent_color,
    targetKobo: wallet.target_kobo === null ? null : String(wallet.target_kobo), balanceKobo: String(wallet.balance_kobo), createdAt: wallet.created_at,
    rule: ruleSummary(rules.find((rule) => rule.wallet_id === wallet.id)),
    history: history.map((row) => ({ id: row.id, reference: `TXN-${row.id.slice(0, 8).toUpperCase()}`, description: row.description, date: row.created_at, status: "completed", amountKobo: String(row.amount_kobo) })),
  };
}

export async function beneficiaryDetail(sql: Sql, userId: string, beneficiaryId: string) {
  const [beneficiary] = await sql<{ id: string; bank_name: string; account_name: string; account_number_last4: string; account_number_encrypted: string | null; category: string; narration: string }[]>`
    SELECT id, bank_name, account_name, account_number_last4, account_number_encrypted, category, narration
    FROM beneficiaries WHERE id = ${beneficiaryId} AND user_id = ${userId} AND archived_at IS NULL
  `;
  if (!beneficiary) return null;
  const [rules, history] = await Promise.all([
    rulesFor(sql, userId),
    sql<{ id: string; rule_name: string; amount_kobo: string; status: string; reason: string | null; created_at: Date }[]>`
      SELECT id, rule_name, amount_kobo, status, reason, created_at
      FROM split_run_items WHERE beneficiary_id = ${beneficiaryId} AND user_id = ${userId} AND status <> 'skipped' ORDER BY created_at DESC LIMIT 50
    `,
  ]);
  const paid = history.filter((row) => row.status === "completed").reduce((sum, row) => sum + BigInt(row.amount_kobo), BigInt(0));
  return {
    id: beneficiary.id, bankName: beneficiary.bank_name, accountName: beneficiary.account_name, category: beneficiary.category, narration: beneficiary.narration,
    // Shown in full to its owner only, on this screen.
    accountNumber: beneficiary.account_number_encrypted ? decryptAccountNumber(beneficiary.account_number_encrypted) : null,
    maskedAccountNumber: `*****${beneficiary.account_number_last4}`,
    totalPaidKobo: paid.toString(),
    rule: ruleSummary(rules.find((rule) => rule.beneficiary_id === beneficiary.id)),
    history: history.map((row) => ({ id: row.id, reference: `PAY-${row.id.slice(0, 8).toUpperCase()}`, description: row.rule_name, date: row.created_at, status: row.status, amountKobo: `-${row.amount_kobo}` })),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (value: string) => UUID.test(value);
