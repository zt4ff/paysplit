import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import test, { after, before } from "node:test";
import postgres from "postgres";
import { encryptAccountNumber } from "../lib/field-crypto.ts";
import { HepaidError } from "../lib/hepaid.ts";
import { recordTopUps } from "../lib/pay-ins.ts";
import { planSplit } from "../lib/split-math.ts";
import { applyTransfer, createSplitRun, runSplits } from "../lib/splits.ts";

process.env.AUTH_SECRET ||= "test-secret-test-secret-test-secret-test";

const rule = (id, destination, method, value) => ({ id, destination, method, amountKobo: method === "fixed_amount" ? BigInt(value) : null, percentBps: method === "percentage" ? value : null });
const amounts = (plan) => plan.map((item) => (item.skipped ? item.skipped : item.amountKobo));

test("percentages that add up to 100% allocate every kobo", () => {
  const plan = planSplit(100n, [rule("a", "wallet", "percentage", 3333), rule("b", "wallet", "percentage", 3333), rule("c", "wallet", "percentage", 3334)]);
  assert.deepEqual(amounts(plan), [33n, 33n, 34n]);
  const thirds = planSplit(1_000_001n, [rule("a", "wallet", "percentage", 5000), rule("b", "wallet", "percentage", 2500), rule("c", "wallet", "percentage", 2500)]);
  assert.deepEqual(amounts(thirds), [500_001n, 250_000n, 250_000n]);
  for (const base of [1n, 7n, 99n, 59_100_001n, 123_456_789n]) {
    const total = planSplit(base, [rule("a", "wallet", "percentage", 1), rule("b", "wallet", "percentage", 4999), rule("c", "wallet", "percentage", 5000)]).reduce((sum, item) => sum + item.amountKobo, 0n);
    assert.equal(total, base);
  }
});

test("a split never allocates more than the pay-in, and rounds shares down", () => {
  const plan = planSplit(1_000_00n, [
    rule("rent", "beneficiary", "fixed_amount", 600_00),
    rule("save", "wallet", "percentage", 3333),
    rule("gift", "beneficiary", "fixed_amount", 200_00),
    rule("rest", "wallet", "percentage", 5000),
  ]);
  // 33.33% of ₦1,000 is ₦333.30; the ₦200 gift no longer fits and is skipped whole; "rest" takes what is left.
  assert.deepEqual(amounts(plan), [600_00n, 333_30n, "insufficient_funds", 66_70n]);
  assert.deepEqual(amounts(planSplit(999n, [rule("a", "wallet", "percentage", 3333)])), [332n]);
  assert.deepEqual(amounts(planSplit(5000n, [rule("a", "beneficiary", "percentage", 100), rule("b", "wallet", "percentage", 0)])), ["below_minimum", "nothing_to_allocate"]);
  assert.throws(() => planSplit(0n, []), RangeError);
});

// Never point this at a real database: the ledger is append-only, so test rows cannot be removed.
const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a disposable Postgres database";
let sql;

before(async () => {
  if (!url) return;
  const migrate = spawnSync(process.execPath, ["scripts/migrate-auth.mjs"], { env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url }, encoding: "utf8" });
  assert.equal(migrate.status, 0, migrate.stderr);
  sql = postgres(url, { max: 10, onnotice: () => {} });
});
after(async () => { await sql?.end(); });

/** A user with a salary account, one wallet rule (40%) and one beneficiary rule (fixed ₦100,000), and one pay-in. */
async function scenario({ kyc = true, payIn = 500_000_00 } = {}) {
  const userId = randomUUID();
  await sql`INSERT INTO users (id, first_name, last_name, email, password_hash) VALUES (${userId}, 'Split', 'Test', ${`${userId}@example.com`}, 'x')`;
  const [collection] = await sql`INSERT INTO ledger_accounts (user_id, kind) VALUES (${userId}, 'collection') RETURNING id`;
  await sql`INSERT INTO collection_accounts (user_id, provider_reference, provider_wallet_id, account_name, bank_accounts) VALUES (${userId}, ${`paysplit-${userId}`}, ${randomUUID()}, 'Split Test', '[]')`;
  if (kyc) await sql`INSERT INTO kyc_onboarding (user_id, profile_status, identity_status, liveness_status, kyc_status) VALUES (${userId}, 'completed', 'mock_passed', 'passed', 'completed')`;
  const [wallet] = await sql`INSERT INTO wallets (user_id, name, category, accent_color) VALUES (${userId}, 'Savings', 'Savings', 'Green') RETURNING id`;
  const [walletAccount] = await sql`INSERT INTO ledger_accounts (user_id, kind, wallet_id) VALUES (${userId}, 'wallet', ${wallet.id}) RETURNING id`;
  const [beneficiary] = await sql`
    INSERT INTO beneficiaries (user_id, bank_name, account_name, account_number_last4, account_number_encrypted, category)
    VALUES (${userId}, 'GTBank', 'Landlord', '6789', ${encryptAccountNumber("0123456789")}, 'Rent') RETURNING id`;
  await sql`INSERT INTO split_rules (user_id, name, priority, wallet_id, method, percent_bps) VALUES (${userId}, 'Save 40%', 1, ${wallet.id}, 'percentage', 4000)`;
  await sql`INSERT INTO split_rules (user_id, name, priority, beneficiary_id, method, amount_kobo) VALUES (${userId}, 'Rent', 2, ${beneficiary.id}, 'fixed_amount', 10000000)`;
  await recordTopUps(sql, userId, [{ id: randomUUID(), type: "TopUp", amount: payIn, fee: 0, reference: `va-${randomUUID()}`, createdAt: new Date().toISOString(), sender: null }]);
  const [{ id: payInId }] = await sql`SELECT id FROM pay_ins WHERE user_id = ${userId}`;
  const balance = async (id) => BigInt((await sql`SELECT balance_kobo FROM ledger_accounts WHERE id = ${id}`)[0].balance_kobo);
  return {
    userId, payInId,
    salary: () => balance(collection.id),
    wallet: () => balance(walletAccount.id),
    items: () => sql`SELECT i.status, i.amount_kobo, i.reason, i.fee_kobo FROM split_run_items i JOIN split_rules r ON r.id = i.rule_id WHERE i.user_id = ${userId} ORDER BY r.priority`,
  };
}

/** Stands in for the bank: records every transfer it is asked to make, keyed by reference like the real idempotency key. */
function fakeBank({ fee = 0, fail = null } = {}) {
  const transfers = new Map();
  let calls = 0;
  return {
    transfers,
    calls: () => calls,
    resolveBankAccount: async () => ({ accountName: "LANDLORD NAME" }),
    createTransfer: async (input) => {
      calls += 1;
      if (fail === "timeout-after-sending") {
        fail = null;
        transfers.set(input.reference, { id: randomUUID(), reference: input.reference, status: "Pending", amount: Number(input.amountKobo), fee, failureReason: null });
        throw new Error("socket hang up");
      }
      if (fail) throw new HepaidError(fail, fail, 422);
      if (!transfers.has(input.reference)) transfers.set(input.reference, { id: randomUUID(), reference: input.reference, status: "Pending", amount: Number(input.amountKobo), fee, failureReason: null });
      return transfers.get(input.reference);
    },
    getTransfer: async (reference) => transfers.get(reference),
  };
}

async function ledgerIsWhole() {
  const [{ total }] = await sql`SELECT COALESCE(SUM(balance_kobo), 0) AS total FROM ledger_accounts`;
  assert.equal(BigInt(total), 0n);
}

test("a pay-in is split once: wallet share moves, beneficiary share is sent to the bank", { skip }, async () => {
  const s = await scenario();
  const bank = fakeBank();
  const first = await runSplits(sql, bank, s.userId, "pay_in");
  assert.deepEqual(first.map((o) => o.status), ["created"]);
  assert.equal(await s.wallet(), 200_000_00n);
  assert.equal(await s.salary(), 200_000_00n);
  assert.equal(bank.transfers.size, 1);
  assert.equal([...bank.transfers.values()][0].amount, 100_000_00);

  // Webhook retries, manual trigger and dashboard reloads all at once: no second run, no second transfer.
  const again = await Promise.all(Array.from({ length: 6 }, (_, i) => (i % 2 ? runSplits(sql, bank, s.userId, "manual") : createSplitRun(sql, s.userId, s.payInId, "manual"))));
  assert.ok(again.flat().every((o) => o.status === "already_split"));
  assert.equal(bank.transfers.size, 1);
  assert.equal(await s.salary(), 200_000_00n);

  const [transfer] = bank.transfers.values();
  await applyTransfer(sql, { ...transfer, status: "Succeeded" });
  await applyTransfer(sql, { ...transfer, status: "Succeeded" });
  assert.deepEqual((await s.items()).map((i) => i.status), ["completed", "completed"]);
  assert.equal(await s.salary(), 200_000_00n);
  await ledgerIsWhole();
});

test("a transfer whose answer was lost is retried with the same reference and paid once", { skip }, async () => {
  const s = await scenario();
  const bank = fakeBank({ fail: "timeout-after-sending" });
  await runSplits(sql, bank, s.userId, "pay_in");
  assert.deepEqual((await s.items()).map((i) => i.status), ["completed", "pending"]);
  await runSplits(sql, bank, s.userId, "pay_in");
  await runSplits(sql, bank, s.userId, "pay_in");
  assert.equal(bank.transfers.size, 1, "one transfer at the bank");
  assert.equal(await s.salary(), 200_000_00n, "the share stays set aside while the outcome is unknown");
});

test("a failed transfer returns the money once; a reversed one returns the amount but not the fee", { skip }, async () => {
  const refused = await scenario();
  await runSplits(sql, fakeBank({ fail: "invalid_recipient" }), refused.userId, "pay_in");
  const [, rent] = await refused.items();
  assert.equal(rent.status, "failed");
  assert.equal(await refused.salary(), 300_000_00n);

  const s = await scenario();
  const bank = fakeBank({ fee: 25_00 });
  await runSplits(sql, bank, s.userId, "pay_in");
  const [transfer] = bank.transfers.values();
  await applyTransfer(sql, { ...transfer, status: "Succeeded" });
  assert.equal(await s.salary(), 200_000_00n - 25_00n);
  await Promise.all([1, 2, 3].map(() => applyTransfer(sql, { ...transfer, status: "Reversed" })));
  assert.equal(await s.salary(), 300_000_00n - 25_00n);
  assert.equal((await s.items())[1].status, "reversed");

  const late = await scenario();
  const lateBank = fakeBank({ fee: 25_00 });
  await runSplits(sql, lateBank, late.userId, "pay_in");
  const [lateTransfer] = lateBank.transfers.values();
  await applyTransfer(sql, { ...lateTransfer, status: "Failed", failureReason: "Bank unavailable" });
  await applyTransfer(sql, { ...lateTransfer, status: "Succeeded" });
  assert.equal(await late.salary(), 300_000_00n, "a failed transfer costs nothing and stays failed");
  await ledgerIsWhole();
});

test("nothing is split until identity checks are complete, then the same pay-in is split", { skip }, async () => {
  const s = await scenario({ kyc: false });
  const bank = fakeBank();
  assert.deepEqual((await runSplits(sql, bank, s.userId, "pay_in")).map((o) => o.status), ["kyc_incomplete"]);
  assert.equal(await s.salary(), 500_000_00n);
  assert.equal(bank.calls(), 0);
  await sql`INSERT INTO kyc_onboarding (user_id, profile_status, identity_status, liveness_status, kyc_status) VALUES (${s.userId}, 'completed', 'mock_passed', 'passed', 'completed')`;
  assert.deepEqual((await runSplits(sql, bank, s.userId, "manual")).map((o) => o.status), ["created"]);
  assert.equal(await s.salary(), 200_000_00n);
});

test("a fixed amount that does not fit is skipped and no money is set aside for it", { skip }, async () => {
  const s = await scenario({ payIn: 100_000_00 });
  const bank = fakeBank();
  await runSplits(sql, bank, s.userId, "pay_in");
  const items = await s.items();
  assert.deepEqual(items.map((i) => [i.status, i.reason]), [["completed", null], ["skipped", "insufficient_funds"]]);
  assert.equal(await s.salary(), 60_000_00n);
  assert.equal(bank.calls(), 0);
});
