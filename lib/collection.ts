import "server-only";
import { sql } from "@/lib/db";
import { createTransfer, createWallet, getTransfer, listWalletMovements, resolveBankAccount, type HepaidBankAccount, type HepaidWallet } from "@/lib/hepaid";
import { sendEmail } from "@/lib/email";
import { deliverEmails } from "@/lib/notifications";
import { recordTopUps } from "@/lib/pay-ins";
import { applyTransfer, runSplits } from "@/lib/splits";

export type CollectionAccount = { accountName: string; bankAccounts: HepaidBankAccount[] };
type Row = { provider_reference: string; account_name: string; bank_accounts: HepaidBankAccount[] | string };

function bankAccounts(value: Row["bank_accounts"]): HepaidBankAccount[] {
  return typeof value === "string" ? JSON.parse(value) : value;
}

async function readRow(userId: string) {
  const [row] = await sql<Row[]>`SELECT provider_reference, account_name, bank_accounts FROM collection_accounts WHERE user_id = ${userId}`;
  return row ?? null;
}

export async function loadCollectionAccount(userId: string): Promise<CollectionAccount | null> {
  const row = await readRow(userId);
  return row ? { accountName: row.account_name, bankAccounts: bankAccounts(row.bank_accounts) } : null;
}

async function save(userId: string, wallet: HepaidWallet): Promise<CollectionAccount> {
  if (wallet.status !== "Active" || !wallet.fundingAccount?.accounts.length) {
    throw new Error(wallet.failureReason || "The bank did not issue an account number.");
  }
  const accounts = wallet.fundingAccount.accounts.map(({ bankCode, bankName, accountNumber, accountName }) => ({ bankCode, bankName, accountNumber, accountName }));
  await sql.begin(async (transaction) => {
    await transaction`INSERT INTO ledger_accounts (user_id, kind) VALUES (${userId}, 'collection') ON CONFLICT (user_id) WHERE kind = 'collection' DO NOTHING`;
    await transaction`
      INSERT INTO collection_accounts (user_id, provider_reference, provider_wallet_id, account_name, bank_accounts)
      VALUES (${userId}, ${wallet.reference}, ${wallet.id}, ${wallet.fundingAccount!.accountName}, ${JSON.stringify(accounts)}::text::jsonb)
      ON CONFLICT (user_id) DO UPDATE SET account_name = EXCLUDED.account_name, bank_accounts = EXCLUDED.bank_accounts, updated_at = NOW()
    `;
  });
  return { accountName: wallet.fundingAccount.accountName, bankAccounts: accounts };
}

/** Reserves the user's salary account. Safe to repeat: the reference is fixed per user. */
export async function openCollectionAccount(user: { id: string; email: string; first_name: string; last_name: string }, identity: { type: "Bvn" | "Nin"; number: string }) {
  const existing = await loadCollectionAccount(user.id);
  if (existing) return existing;
  const wallet = await createWallet({
    reference: `paysplit-${user.id}`,
    customer: { email: user.email, name: `${user.first_name} ${user.last_name}`.trim(), externalId: user.id },
    identity,
  });
  return save(user.id, wallet);
}

/**
 * Reads the account's statement from HePaid and records any pay-in not seen
 * yet. HePaid is the source of truth, so this is what the webhook runs too:
 * a webhook body is never trusted for amounts.
 */
export async function syncPayIns(userId: string) {
  const row = await readRow(userId);
  if (!row) return 0;
  let recorded = 0;
  for (let page = 1; page <= 20; page += 1) {
    const { items } = await listWalletMovements(row.provider_reference, page);
    const added = await recordTopUps(sql, userId, [...items].reverse());
    recorded += added;
    // Newest first: a full page with nothing new means everything older is already recorded.
    if (items.length < 100 || added === 0) break;
  }
  return recorded;
}

/** Email is best effort: a mail outage must never fail a split. Unsent emails stay queued for the next pass. */
export async function sendNotificationEmails(userId: string) {
  const baseUrl = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
  await deliverEmails(sql, sendEmail, baseUrl, userId).catch(() => undefined);
}

const provider = { resolveBankAccount, createTransfer, getTransfer };

/** Catches up on pay-ins, splits any that have not been split, and moves bank transfers along. */
export async function syncAndSplit(userId: string, trigger: "pay_in" | "manual") {
  const recorded = await syncPayIns(userId);
  const outcomes = await runSplits(sql, provider, userId, trigger);
  await sendNotificationEmails(userId);
  return { recorded, outcomes };
}

export async function syncAndSplitForWallet(providerReference: string) {
  const [row] = await sql<{ user_id: string }[]>`SELECT user_id FROM collection_accounts WHERE provider_reference = ${providerReference}`;
  if (row) await syncAndSplit(row.user_id, "pay_in");
}

/** A transfer webhook is only a prompt: the status is read back from HePaid before anything changes. */
export async function refreshTransfer(reference: string) {
  const [item] = await sql<{ user_id: string }[]>`SELECT user_id FROM split_run_items WHERE transfer_reference = ${reference}`;
  if (!item) return;
  await applyTransfer(sql, await getTransfer(reference));
  await sendNotificationEmails(item.user_id);
}
