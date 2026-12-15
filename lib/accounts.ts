import "server-only";
import { createCipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { TransactionSql } from "postgres";
import { sql } from "@/lib/db";
import { nairaToKobo, percentToBasisPoints } from "@/lib/money";

function fieldKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  return Buffer.from(hkdfSync("sha256", secret, "", "paysplit:beneficiary-account-number", 32));
}

// AES-256-GCM, stored as v1.<iv>.<tag>.<ciphertext> in base64url.
function encryptAccountNumber(accountNumber: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", fieldKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(accountNumber, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), ciphertext].map((part) => (typeof part === "string" ? part : part.toString("base64url"))).join(".");
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

async function ensureCollectionAccount(transaction: TransactionSql, userId: string) {
  await transaction`
    INSERT INTO ledger_accounts (user_id, kind) VALUES (${userId}, 'collection')
    ON CONFLICT (user_id) WHERE kind = 'collection' DO NOTHING
  `;
}

/**
 * Mirrors what the setup checklist saved into the real wallet, beneficiary and
 * split-rule rows. Safe to repeat: each user has at most one row per table
 * that came from setup, and it is updated in place.
 */
export async function syncSetupAccounts(transaction: TransactionSql, userId: string, formData: Record<string, unknown>, accountNumber?: string) {
  await ensureCollectionAccount(transaction, userId);

  const wallet = record(formData.wallet);
  let walletId: string | undefined;
  if (wallet && typeof wallet.walletName === "string") {
    const target = wallet.noTargetAmount === true || typeof wallet.budgetTargetAmount !== "number" ? null : nairaToKobo(wallet.budgetTargetAmount).toString();
    const [row] = await transaction<{ id: string }[]>`
      INSERT INTO wallets (user_id, name, category, accent_color, target_kobo, from_setup)
      VALUES (${userId}, ${wallet.walletName}, ${String(wallet.category)}, ${String(wallet.accentColor)}, ${target}::bigint, TRUE)
      ON CONFLICT (user_id) WHERE from_setup DO UPDATE
      SET name = EXCLUDED.name, category = EXCLUDED.category, accent_color = EXCLUDED.accent_color, target_kobo = EXCLUDED.target_kobo, updated_at = NOW()
      RETURNING id
    `;
    walletId = row.id;
    await transaction`INSERT INTO ledger_accounts (user_id, kind, wallet_id) VALUES (${userId}, 'wallet', ${walletId}) ON CONFLICT (wallet_id) DO NOTHING`;
  }

  const recipient = record(formData.recipient);
  let beneficiaryId: string | undefined;
  if (recipient && typeof recipient.accountName === "string" && typeof recipient.maskedAccountNumber === "string") {
    const encrypted = accountNumber ? encryptAccountNumber(accountNumber) : null;
    const [row] = await transaction<{ id: string }[]>`
      INSERT INTO beneficiaries (user_id, bank_name, account_name, account_number_last4, account_number_encrypted, category, narration, from_setup)
      VALUES (${userId}, ${String(recipient.bankName)}, ${recipient.accountName}, ${recipient.maskedAccountNumber.slice(-4)}, ${encrypted}, ${String(recipient.category)}, ${String(recipient.narration ?? "")}, TRUE)
      ON CONFLICT (user_id) WHERE from_setup DO UPDATE
      SET bank_name = EXCLUDED.bank_name, account_name = EXCLUDED.account_name, account_number_last4 = EXCLUDED.account_number_last4,
          account_number_encrypted = COALESCE(EXCLUDED.account_number_encrypted, beneficiaries.account_number_encrypted),
          category = EXCLUDED.category, narration = EXCLUDED.narration, updated_at = NOW()
      RETURNING id
    `;
    beneficiaryId = row.id;
  }

  const rule = record(formData.rules);
  const toWallet = rule?.destinationType === "wallet";
  const destinationId = toWallet ? walletId : beneficiaryId;
  if (rule && destinationId && typeof rule.ruleName === "string" && typeof rule.allocationValue === "number") {
    const fixed = rule.allocationMethod === "fixed_amount";
    const amount = fixed ? nairaToKobo(rule.allocationValue).toString() : null;
    const basisPoints = fixed ? null : percentToBasisPoints(rule.allocationValue);
    await transaction`
      INSERT INTO split_rules (user_id, name, priority, wallet_id, beneficiary_id, method, amount_kobo, percent_bps, from_setup)
      VALUES (${userId}, ${rule.ruleName}, ${Number(rule.priority)}, ${toWallet ? destinationId : null}, ${toWallet ? null : destinationId}, ${fixed ? "fixed_amount" : "percentage"}, ${amount}::bigint, ${basisPoints}, TRUE)
      ON CONFLICT (user_id) WHERE from_setup DO UPDATE
      SET name = EXCLUDED.name, priority = EXCLUDED.priority, wallet_id = EXCLUDED.wallet_id, beneficiary_id = EXCLUDED.beneficiary_id,
          method = EXCLUDED.method, amount_kobo = EXCLUDED.amount_kobo, percent_bps = EXCLUDED.percent_bps, updated_at = NOW()
    `;
  }
}

export type AccountsSummary = {
  collectionBalanceKobo: string;
  walletsBalanceKobo: string;
  wallets: { id: string; name: string; category: string; accentColor: string; targetKobo: string | null; balanceKobo: string }[];
  beneficiaries: { id: string; bankName: string; accountName: string; maskedAccountNumber: string; category: string; narration: string }[];
  splitRules: { id: string; name: string; priority: number; destinationType: "wallet" | "beneficiary"; destinationId: string; method: "fixed_amount" | "percentage"; amountKobo: string | null; percentBps: number | null; active: boolean }[];
};

export async function loadAccounts(userId: string): Promise<AccountsSummary> {
  let [collection] = await sql<{ balance_kobo: string }[]>`SELECT balance_kobo FROM ledger_accounts WHERE user_id = ${userId} AND kind = 'collection'`;
  if (!collection) {
    // First visit: open the collection account and bring over anything saved in setup before the ledger existed.
    await sql.begin(async (transaction) => {
      const [setup] = await transaction<{ form_data: Record<string, unknown> | string }[]>`SELECT form_data FROM setup_checklist WHERE user_id = ${userId} FOR UPDATE`;
      const formData = typeof setup?.form_data === "string" ? record(JSON.parse(setup.form_data)) : record(setup?.form_data);
      try {
        await transaction.savepoint((savepoint) => syncSetupAccounts(savepoint, userId, formData ?? {}));
      } catch (error) {
        // Setup data saved before amounts were validated to two decimals cannot be carried over.
        if (!(error instanceof RangeError)) throw error;
        await ensureCollectionAccount(transaction, userId);
      }
    });
    collection = { balance_kobo: "0" };
  }

  const [wallets, beneficiaries, splitRules] = await Promise.all([
    sql<{ id: string; name: string; category: string; accent_color: string; target_kobo: string | null; balance_kobo: string }[]>`
      SELECT w.id, w.name, w.category, w.accent_color, w.target_kobo, a.balance_kobo
      FROM wallets w JOIN ledger_accounts a ON a.wallet_id = w.id
      WHERE w.user_id = ${userId} AND w.archived_at IS NULL ORDER BY w.created_at
    `,
    sql<{ id: string; bank_name: string; account_name: string; account_number_last4: string; category: string; narration: string }[]>`
      SELECT id, bank_name, account_name, account_number_last4, category, narration
      FROM beneficiaries WHERE user_id = ${userId} AND archived_at IS NULL ORDER BY created_at
    `,
    sql<{ id: string; name: string; priority: number; wallet_id: string | null; beneficiary_id: string | null; method: "fixed_amount" | "percentage"; amount_kobo: string | null; percent_bps: number | null; active: boolean }[]>`
      SELECT id, name, priority, wallet_id, beneficiary_id, method, amount_kobo, percent_bps, active
      FROM split_rules WHERE user_id = ${userId} ORDER BY priority, created_at
    `,
  ]);

  return {
    collectionBalanceKobo: String(collection.balance_kobo),
    walletsBalanceKobo: wallets.reduce((sum, wallet) => sum + BigInt(wallet.balance_kobo), BigInt(0)).toString(),
    wallets: wallets.map((wallet) => ({ id: wallet.id, name: wallet.name, category: wallet.category, accentColor: wallet.accent_color, targetKobo: wallet.target_kobo === null ? null : String(wallet.target_kobo), balanceKobo: String(wallet.balance_kobo) })),
    beneficiaries: beneficiaries.map((beneficiary) => ({ id: beneficiary.id, bankName: beneficiary.bank_name, accountName: beneficiary.account_name, maskedAccountNumber: `••••••${beneficiary.account_number_last4}`, category: beneficiary.category, narration: beneficiary.narration })),
    splitRules: splitRules.map((rule) => ({ id: rule.id, name: rule.name, priority: rule.priority, destinationType: rule.wallet_id ? "wallet" as const : "beneficiary" as const, destinationId: (rule.wallet_id ?? rule.beneficiary_id)!, method: rule.method, amountKobo: rule.amount_kobo === null ? null : String(rule.amount_kobo), percentBps: rule.percent_bps, active: rule.active })),
  };
}
