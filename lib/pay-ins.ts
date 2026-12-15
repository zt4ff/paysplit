import type { Sql } from "postgres";
import type { HepaidMovement } from "./hepaid.ts";
import { naira, notify } from "./notifications.ts";
import { postLedgerTransaction, systemLedgerAccountId } from "./ledger.ts";

/**
 * Records wallet top-ups as pay-ins and credits the collection ledger account,
 * once each: the movement id is the idempotency key, so replays change nothing.
 * Returns how many were new.
 */
export async function recordTopUps(sql: Sql, userId: string, movements: HepaidMovement[]) {
  let recorded = 0;
  for (const movement of movements) {
    // A bank transfer into the account, or the employer paying into the wallet from inside HePaid.
    if (movement.type !== "TopUp" && movement.type !== "Credit") continue;
    if (!Number.isSafeInteger(movement.amount) || movement.amount <= 0) continue;
    const created = await sql.begin(async (transaction) => {
      const [collection] = await transaction<{ id: string }[]>`
        SELECT id FROM ledger_accounts WHERE user_id = ${userId} AND kind = 'collection'
      `;
      if (!collection) throw new Error("The user has no collection ledger account.");
      const funding = await systemLedgerAccountId(transaction, "external_funding");
      const amount = BigInt(movement.amount);
      const posted = await postLedgerTransaction(transaction, {
        userId,
        kind: "pay_in",
        idempotencyKey: `hepaid:top-up:${movement.id}`,
        description: movement.sender?.accountName ? `Pay-in from ${movement.sender.accountName}` : "Pay-in",
        metadata: { provider: "hepaid", movementId: movement.id, reference: movement.reference },
        entries: [
          { accountId: funding, amountKobo: -amount },
          { accountId: collection.id, amountKobo: amount },
        ],
      });
      const [row] = await transaction<{ id: string }[]>`
        INSERT INTO pay_ins (user_id, provider_movement_id, provider_reference, amount_kobo, fee_kobo, sender_name, sender_bank_code, sender_account_last4, paid_at, ledger_transaction_id)
        VALUES (${userId}, ${movement.id}, ${movement.reference}, ${movement.amount}, ${Math.max(0, movement.fee || 0)},
          ${movement.sender?.accountName ?? null}, ${movement.sender?.bankCode ?? null}, ${movement.sender?.accountNumber?.slice(-4) ?? null},
          ${movement.createdAt}, ${posted.id})
        ON CONFLICT (provider_movement_id) DO NOTHING
        RETURNING id
      `;
      if (row) {
        await notify(transaction, {
          userId, kind: "pay_in_received", dedupeKey: `pay-in:${row.id}`, title: "Money received",
          body: `${naira(amount)} was paid into your salary account${movement.sender?.accountName ? ` by ${movement.sender.accountName}` : ""}.`,
        });
      }
      return Boolean(row);
    });
    if (created) recorded += 1;
  }
  return recorded;
}
