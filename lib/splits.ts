import type { Sql, TransactionSql } from "postgres";
import { naira, notify, notifySplitFinished } from "./notifications.ts";
import { decryptAccountNumber } from "./field-crypto.ts";
import { HepaidError, type HepaidTransfer } from "./hepaid.ts";
import { postLedgerTransaction, systemLedgerAccountId } from "./ledger.ts";
import { BANK_CODES } from "./setup-config.ts";
import { planSplit, type SplitRuleInput } from "./split-math.ts";

/** The payment provider calls the engine needs; injected so tests can stand in for the bank. */
export type TransferProvider = {
  resolveBankAccount(bankCode: string, accountNumber: string): Promise<{ accountName: string }>;
  createTransfer(input: { reference: string; amountKobo: bigint; sourceWallet: string; narration: string; recipient: { bankCode: string; accountNumber: string; accountName: string } }): Promise<HepaidTransfer>;
  getTransfer(reference: string): Promise<HepaidTransfer>;
};

export type SplitRunOutcome = { status: "created"; runId: string } | { status: "already_split" | "kyc_incomplete" | "no_rules" | "not_found" | "nothing_to_split" };

type RuleRow = { id: string; name: string; method: "fixed_amount" | "percentage"; amount_kobo: string | null; percent_bps: number | null; wallet_id: string | null; beneficiary_id: string | null; wallet_account_id: string | null };

async function collectionAccountId(transaction: TransactionSql, userId: string, lock = false) {
  const [account] = lock
    ? await transaction<{ id: string; balance_kobo: string }[]>`SELECT id, balance_kobo FROM ledger_accounts WHERE user_id = ${userId} AND kind = 'collection' FOR UPDATE`
    : await transaction<{ id: string; balance_kobo: string }[]>`SELECT id, balance_kobo FROM ledger_accounts WHERE user_id = ${userId} AND kind = 'collection'`;
  if (!account) throw new Error("The user has no collection ledger account.");
  return account;
}

/**
 * Splits one pay-in by the user's active rules, all in one database
 * transaction: wallet shares move straight away, and each beneficiary's share
 * is set aside (debited from the salary account) before any bank transfer is
 * sent. A pay-in can only ever get one run.
 */
export async function createSplitRun(sql: Sql, userId: string, payInId: string, trigger: "pay_in" | "manual"): Promise<SplitRunOutcome> {
  return sql.begin(async (transaction): Promise<SplitRunOutcome> => {
    // Locking the salary account makes runs for one user take turns.
    const collection = await collectionAccountId(transaction, userId, true);
    const [payIn] = await transaction<{ id: string; amount_kobo: string }[]>`SELECT id, amount_kobo FROM pay_ins WHERE id = ${payInId} AND user_id = ${userId}`;
    if (!payIn) return { status: "not_found" };
    const [existing] = await transaction`SELECT 1 FROM split_runs WHERE pay_in_id = ${payInId}`;
    if (existing) return { status: "already_split" };

    // Money only leaves once identity checks are complete.
    const [kyc] = await transaction`
      SELECT 1 FROM kyc_onboarding
      WHERE user_id = ${userId} AND profile_status = 'completed' AND identity_status = 'mock_passed' AND liveness_status = 'passed'
    `;
    if (!kyc) return { status: "kyc_incomplete" };

    const rules = await transaction<RuleRow[]>`
      SELECT r.id, r.name, r.method, r.amount_kobo, r.percent_bps, r.wallet_id, r.beneficiary_id, a.id AS wallet_account_id
      FROM split_rules r
      LEFT JOIN wallets w ON w.id = r.wallet_id
      LEFT JOIN beneficiaries b ON b.id = r.beneficiary_id
      LEFT JOIN ledger_accounts a ON a.wallet_id = w.id
      WHERE r.user_id = ${userId} AND r.active AND COALESCE(w.archived_at, b.archived_at) IS NULL
      ORDER BY r.priority, r.created_at, r.id
    `;
    if (!rules.length) return { status: "no_rules" };

    const payInAmount = BigInt(payIn.amount_kobo);
    const balance = BigInt(collection.balance_kobo);
    const base = payInAmount < balance ? payInAmount : balance;
    if (base <= BigInt(0)) return { status: "nothing_to_split" };

    const [run] = await transaction<{ id: string }[]>`
      INSERT INTO split_runs (user_id, pay_in_id, trigger, base_amount_kobo) VALUES (${userId}, ${payInId}, ${trigger}, ${base.toString()}::bigint)
      ON CONFLICT (pay_in_id) DO NOTHING RETURNING id
    `;
    if (!run) return { status: "already_split" };

    const inputs: SplitRuleInput[] = rules.map((rule) => ({
      id: rule.id,
      destination: rule.wallet_id ? "wallet" : "beneficiary",
      method: rule.method,
      amountKobo: rule.amount_kobo === null ? null : BigInt(rule.amount_kobo),
      percentBps: rule.percent_bps,
    }));
    const payoutAccount = await systemLedgerAccountId(transaction, "external_payout");
    const allocations = planSplit(base, inputs);
    for (const [index, rule] of rules.entries()) {
      const { amountKobo, skipped } = allocations[index];
      const [item] = await transaction<{ id: string }[]>`
        INSERT INTO split_run_items (run_id, user_id, rule_id, rule_name, method, rule_amount_kobo, rule_percent_bps, wallet_id, beneficiary_id, amount_kobo, status, reason)
        VALUES (${run.id}, ${userId}, ${rule.id}, ${rule.name}, ${rule.method}, ${rule.amount_kobo}::bigint, ${rule.percent_bps}, ${rule.wallet_id}, ${rule.beneficiary_id},
          ${amountKobo.toString()}::bigint, ${skipped ? "skipped" : rule.wallet_id ? "completed" : "pending"}, ${skipped})
        RETURNING id
      `;
      if (skipped) continue;
      const toWallet = Boolean(rule.wallet_id);
      if (toWallet && !rule.wallet_account_id) throw new Error("The wallet has no ledger account.");
      const posted = await postLedgerTransaction(transaction, {
        userId,
        kind: toWallet ? "wallet_allocation" : "payout",
        idempotencyKey: `split-item:${item.id}`,
        description: rule.name,
        metadata: { runId: run.id, itemId: item.id },
        entries: [
          { accountId: collection.id, amountKobo: -amountKobo },
          { accountId: toWallet ? rule.wallet_account_id! : payoutAccount, amountKobo },
        ],
      });
      await transaction`
        UPDATE split_run_items SET ledger_transaction_id = ${posted.id}, transfer_reference = ${toWallet ? null : `ps-${item.id}`} WHERE id = ${item.id}
      `;
    }
    await notifySplitFinished(transaction, run.id);
    return { status: "created", runId: run.id };
  });
}

type PendingItem = { id: string; run_id: string; rule_name: string; user_id: string; amount_kobo: string; transfer_reference: string; fee_kobo: string; fee_posted: boolean; status: string };

/** Puts back what was set aside for a transfer that will not happen, exactly once, and closes the item. */
async function settleItem(sql: Sql, reference: string, next: "completed" | "failed" | "reversed", reason: string | null, fee?: bigint) {
  await sql.begin(async (transaction) => {
    const [item] = await transaction<PendingItem[]>`
      SELECT id, run_id, rule_name, user_id, amount_kobo, transfer_reference, fee_kobo, fee_posted, status FROM split_run_items WHERE transfer_reference = ${reference} FOR UPDATE
    `;
    // A bank may send back a transfer it first confirmed; nothing else changes a closed item.
    if (!item || !(item.status === "pending" || (item.status === "completed" && next === "reversed"))) return;
    const collection = await collectionAccountId(transaction, item.user_id);
    const payoutAccount = await systemLedgerAccountId(transaction, "external_payout");

    let feePosted = item.fee_posted;
    const feeKobo = fee ?? BigInt(item.fee_kobo);
    if (feeKobo > BigInt(0) && !feePosted && next !== "failed") {
      try {
        await postLedgerTransaction(transaction, {
          userId: item.user_id, kind: "payout", idempotencyKey: `split-item:${item.id}:fee`, description: "Transfer fee", metadata: { itemId: item.id },
          entries: [{ accountId: collection.id, amountKobo: -feeKobo }, { accountId: payoutAccount, amountKobo: feeKobo }],
        });
        feePosted = true;
      } catch (error) {
        // The provider took the fee from money held in the user's wallets; leave it visible as unposted rather than lose the outcome.
        if ((error as { code?: string }).code !== "insufficient_funds") throw error;
      }
    }
    if (next !== "completed") {
      // A failed transfer returns the amount and the fee; a reversed one returns the amount only.
      const back = BigInt(item.amount_kobo) + (next === "failed" && feePosted ? feeKobo : BigInt(0));
      await postLedgerTransaction(transaction, {
        userId: item.user_id, kind: "payout_reversal", idempotencyKey: `split-item:${item.id}:${next}`, description: next === "failed" ? "Transfer failed" : "Transfer returned by the bank", metadata: { itemId: item.id },
        entries: [{ accountId: payoutAccount, amountKobo: -back }, { accountId: collection.id, amountKobo: back }],
      });
    }
    await transaction`
      UPDATE split_run_items SET status = ${next}, reason = ${reason}, fee_kobo = ${feeKobo.toString()}::bigint, fee_posted = ${feePosted}, updated_at = NOW() WHERE id = ${item.id}
    `;
    if (next !== "completed") {
      await notify(transaction, {
        userId: item.user_id, kind: next === "failed" ? "transfer_failed" : "transfer_returned", dedupeKey: `item:${item.id}:${next}`,
        title: next === "failed" ? `Transfer for "${item.rule_name}" failed` : `Transfer for "${item.rule_name}" was returned`,
        body: `${naira(item.amount_kobo)} is back in your salary account. ${reason ?? ""}`.trim(),
      });
    }
    await notifySplitFinished(transaction, item.run_id);
  });
}

/** Applies what the provider says about a transfer. Safe to call any number of times, in any order. */
export async function applyTransfer(sql: Sql, transfer: HepaidTransfer) {
  const fee = BigInt(Math.max(0, transfer.fee || 0));
  await sql`
    UPDATE split_run_items SET provider_transfer_id = ${transfer.id}, fee_kobo = ${fee.toString()}::bigint, updated_at = NOW()
    WHERE transfer_reference = ${transfer.reference} AND status = 'pending'
  `;
  if (transfer.status === "Succeeded") await settleItem(sql, transfer.reference, "completed", null, fee);
  else if (transfer.status === "Failed") await settleItem(sql, transfer.reference, "failed", transfer.failureReason || "The bank could not complete the transfer.", fee);
  else if (transfer.status === "Reversed") await settleItem(sql, transfer.reference, "reversed", transfer.failureReason || "The receiving bank sent the money back.", fee);
}

function retryable(error: unknown) {
  if (!(error instanceof HepaidError)) return true; // network failure or timeout: the outcome is unknown
  return error.status >= 500 || error.status === 429 || ["idempotency_in_progress", "no_gateway_available", "transfers_not_available"].includes(error.code);
}

/**
 * Sends the bank transfers that are set aside but not yet with the provider,
 * and asks the provider about the ones that are. The transfer reference is
 * also the idempotency key, so a retry after a timeout cannot pay twice.
 */
export async function processTransfers(sql: Sql, provider: TransferProvider, userId: string) {
  const items = await sql<{ id: string; amount_kobo: string; transfer_reference: string; provider_transfer_id: string | null; rule_name: string; bank_name: string; narration: string; account_number_encrypted: string | null; wallet_reference: string | null }[]>`
    SELECT i.id, i.amount_kobo, i.transfer_reference, i.provider_transfer_id, i.rule_name, b.bank_name, b.narration, b.account_number_encrypted,
      (SELECT provider_reference FROM collection_accounts c WHERE c.user_id = i.user_id) AS wallet_reference
    FROM split_run_items i JOIN beneficiaries b ON b.id = i.beneficiary_id
    WHERE i.user_id = ${userId} AND i.status = 'pending' ORDER BY i.created_at, i.id
  `;
  for (const item of items) {
    try {
      if (item.provider_transfer_id) {
        await applyTransfer(sql, await provider.getTransfer(item.transfer_reference));
        continue;
      }
      const bankCode = BANK_CODES[item.bank_name];
      if (!bankCode || !item.account_number_encrypted || !item.wallet_reference) {
        await settleItem(sql, item.transfer_reference, "failed", "Add this beneficiary's full account details again before it can be paid.");
        continue;
      }
      const accountNumber = decryptAccountNumber(item.account_number_encrypted);
      const { accountName } = await provider.resolveBankAccount(bankCode, accountNumber);
      const transfer = await provider.createTransfer({
        reference: item.transfer_reference,
        amountKobo: BigInt(item.amount_kobo),
        sourceWallet: item.wallet_reference,
        narration: (item.narration || item.rule_name).slice(0, 100),
        recipient: { bankCode, accountNumber, accountName },
      });
      await applyTransfer(sql, transfer);
    } catch (error) {
      if (error instanceof HepaidError && error.code === "duplicate_reference") {
        // Already sent on an earlier attempt whose answer was lost.
        await applyTransfer(sql, await provider.getTransfer(item.transfer_reference)).catch(() => undefined);
      } else if (!retryable(error)) {
        const code = (error as HepaidError).code;
        const reason = code === "invalid_recipient" ? "The bank could not find this account." : code === "insufficient_balance" ? "Not enough money to cover the transfer and its fee." : "The transfer was refused.";
        await settleItem(sql, item.transfer_reference, "failed", reason);
      }
      // Otherwise leave it pending: the next pass retries with the same reference.
    }
  }
}

/** Runs the split for every pay-in that has not had one, oldest first, then moves transfers along. */
export async function runSplits(sql: Sql, provider: TransferProvider, userId: string, trigger: "pay_in" | "manual") {
  const payIns = await sql<{ id: string }[]>`
    SELECT p.id FROM pay_ins p WHERE p.user_id = ${userId} AND NOT EXISTS (SELECT 1 FROM split_runs r WHERE r.pay_in_id = p.id) ORDER BY p.paid_at, p.created_at
  `;
  const outcomes: SplitRunOutcome[] = [];
  for (const payIn of payIns) outcomes.push(await createSplitRun(sql, userId, payIn.id, trigger));
  await processTransfers(sql, provider, userId);
  return outcomes;
}
