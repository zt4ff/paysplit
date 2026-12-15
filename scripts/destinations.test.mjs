import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import test, { after, before } from "node:test";
import postgres from "postgres";
import {
  DestinationError, archiveBeneficiary, archiveWallet, beneficiaryDetail, createBeneficiary, createWallet, listDestinations,
  updateBeneficiary, updateWallet, walletDetail, withdrawFromWallet,
} from "../lib/destinations.ts";
import { HepaidError } from "../lib/hepaid.ts";
import { recordTopUps } from "../lib/pay-ins.ts";

process.env.AUTH_SECRET ||= "test-secret-test-secret-test-secret-test";

// Never point this at a real database: the ledger is append-only, so test rows cannot be removed.
const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a disposable Postgres database";
let sql;

before(async () => {
  if (!url) return;
  const migrate = spawnSync(process.execPath, ["scripts/migrate-auth.mjs"], { env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url }, encoding: "utf8" });
  assert.equal(migrate.status, 0, migrate.stderr);
  sql = postgres(url, { max: 5, onnotice: () => {} });
});
after(async () => { await sql?.end(); });

async function user() {
  const userId = randomUUID();
  await sql`INSERT INTO users (id, first_name, last_name, email, password_hash) VALUES (${userId}, 'Dest', 'Test', ${`${userId}@example.com`}, 'x')`;
  await sql`INSERT INTO ledger_accounts (user_id, kind) VALUES (${userId}, 'collection')`;
  return userId;
}
const bank = async (_code, accountNumber) => {
  if (accountNumber === "0000000000") throw new HepaidError("invalid_recipient", "Invalid account details supplied", 400);
  return { accountName: "ADA LOVELACE" };
};
const walletBody = { name: "Trip", category: "Travel", accentColor: "Blue", targetAmount: 1500.5 };
const beneficiaryBody = { bankName: "GTBank", accountNumber: "0123456789", category: "Savings", narration: "Rent" };
const rejects = (promise, status) => assert.rejects(promise, (error) => error instanceof DestinationError && error.status === status);

test("a wallet is created with its own balance, validated, and edited only by its owner", { skip }, async () => {
  const owner = await user();
  const stranger = await user();
  const id = await createWallet(sql, owner, walletBody);
  const { wallets } = await listDestinations(sql, owner);
  assert.deepEqual(wallets.map((wallet) => [wallet.name, wallet.targetKobo, wallet.balanceKobo]), [["Trip", "150050", "0"]]);
  assert.equal((await listDestinations(sql, stranger)).wallets.length, 0);

  await rejects(createWallet(sql, owner, { ...walletBody, name: "x" }), 400);
  await rejects(createWallet(sql, owner, { ...walletBody, targetAmount: 10.001 }), 400);
  await rejects(createWallet(sql, owner, { ...walletBody, targetAmount: -5 }), 400);
  await rejects(createWallet(sql, owner, { ...walletBody, accentColor: "Pink" }), 400);

  await updateWallet(sql, owner, id, { ...walletBody, name: "Trip 2027", targetAmount: null });
  assert.equal((await walletDetail(sql, owner, id)).targetKobo, null);
  await rejects(updateWallet(sql, stranger, id, walletBody), 404);
  assert.equal(await walletDetail(sql, stranger, id), null);
  await rejects(archiveWallet(sql, stranger, id), 404);
  await rejects(withdrawFromWallet(sql, stranger, id, { amount: 1, requestId: randomUUID() }), 404);
});

test("a beneficiary is saved with the bank's name and an encrypted account number", { skip }, async () => {
  const owner = await user();
  const stranger = await user();
  await rejects(createBeneficiary(sql, bank, owner, { ...beneficiaryBody, accountNumber: "0000000000" }), 422);
  await rejects(createBeneficiary(sql, bank, owner, { ...beneficiaryBody, accountNumber: "123" }), 400);
  await rejects(createBeneficiary(sql, bank, owner, { ...beneficiaryBody, bankName: "Bank of Nowhere" }), 400);

  const id = await createBeneficiary(sql, bank, owner, { ...beneficiaryBody, accountName: "SOMEONE ELSE" });
  const [stored] = await sql`SELECT account_name, account_number_encrypted FROM beneficiaries WHERE id = ${id}`;
  assert.equal(stored.account_name, "ADA LOVELACE");
  assert.ok(!stored.account_number_encrypted.includes("0123456789"));

  const listed = JSON.stringify(await listDestinations(sql, owner));
  assert.ok(listed.includes("*****6789") && !listed.includes("0123456789"));
  assert.equal((await beneficiaryDetail(sql, owner, id)).accountNumber, "0123456789");
  assert.equal(await beneficiaryDetail(sql, stranger, id), null);
  await rejects(updateBeneficiary(sql, bank, stranger, id, beneficiaryBody), 404);
  await rejects(archiveBeneficiary(sql, stranger, id), 404);

  // Category and narration can change without the account number; the bank cannot.
  await updateBeneficiary(sql, bank, owner, id, { ...beneficiaryBody, accountNumber: "", category: "Other", narration: "" });
  assert.equal((await beneficiaryDetail(sql, owner, id)).accountNumber, "0123456789");
  await rejects(updateBeneficiary(sql, bank, owner, id, { ...beneficiaryBody, accountNumber: "", bankName: "UBA" }), 400);
  await updateBeneficiary(sql, bank, owner, id, { ...beneficiaryBody, accountNumber: "1111111111", bankName: "UBA" });
  assert.equal((await beneficiaryDetail(sql, owner, id)).accountNumber, "1111111111");
});

test("removing a destination switches off its rules and keeps its history", { skip }, async () => {
  const owner = await user();
  const walletId = await createWallet(sql, owner, walletBody);
  const beneficiaryId = await createBeneficiary(sql, bank, owner, beneficiaryBody);
  await sql`INSERT INTO split_rules (user_id, name, priority, wallet_id, method, percent_bps) VALUES (${owner}, 'Save', 1, ${walletId}, 'percentage', 4000)`;
  await sql`INSERT INTO split_rules (user_id, name, priority, beneficiary_id, method, amount_kobo) VALUES (${owner}, 'Rent', 2, ${beneficiaryId}, 'fixed_amount', 100000)`;
  assert.equal((await listDestinations(sql, owner)).wallets[0].rule.percentBps, 4000);

  await archiveWallet(sql, owner, walletId);
  await archiveBeneficiary(sql, owner, beneficiaryId);
  const after = await listDestinations(sql, owner);
  assert.deepEqual([after.wallets.length, after.beneficiaries.length], [0, 0]);
  assert.deepEqual((await sql`SELECT active FROM split_rules WHERE user_id = ${owner}`).map((rule) => rule.active), [false, false]);
  assert.equal((await sql`SELECT COUNT(*)::int AS n FROM wallets WHERE id = ${walletId}`)[0].n, 1);
  await rejects(archiveWallet(sql, owner, walletId), 404);
});

test("wallet money moves back to the salary account once, and a funded wallet cannot be removed", { skip }, async () => {
  const owner = await user();
  const walletId = await createWallet(sql, owner, walletBody);
  await sql`INSERT INTO collection_accounts (user_id, provider_reference, provider_wallet_id, account_name, bank_accounts) VALUES (${owner}, ${`paysplit-${owner}`}, ${randomUUID()}, 'Dest Test', '[]')`;
  await sql`INSERT INTO kyc_onboarding (user_id, profile_status, identity_status, liveness_status, kyc_status) VALUES (${owner}, 'completed', 'mock_passed', 'passed', 'completed')`;
  await sql`INSERT INTO split_rules (user_id, name, priority, wallet_id, method, percent_bps) VALUES (${owner}, 'Save', 1, ${walletId}, 'percentage', 4000)`;
  // An employer paying into the wallet from inside HePaid counts as a pay-in too.
  await recordTopUps(sql, owner, [{ id: randomUUID(), type: "Credit", amount: 100_000, fee: 0, reference: `c-${randomUUID()}`, createdAt: new Date().toISOString(), sender: null }]);
  const { createSplitRun } = await import("../lib/splits.ts");
  const [{ id: payInId }] = await sql`SELECT id FROM pay_ins WHERE user_id = ${owner}`;
  await createSplitRun(sql, owner, payInId, "pay_in");
  const balances = async () => (await sql`SELECT kind, balance_kobo FROM ledger_accounts WHERE user_id = ${owner} ORDER BY kind`).map((row) => Number(row.balance_kobo));
  assert.deepEqual(await balances(), [60_000, 40_000]);

  await rejects(archiveWallet(sql, owner, walletId), 409);
  await rejects(withdrawFromWallet(sql, owner, walletId, { amount: 400.01, requestId: randomUUID() }), 400);
  await rejects(withdrawFromWallet(sql, owner, walletId, { amount: 0, requestId: randomUUID() }), 400);
  const requestId = randomUUID();
  await Promise.all([1, 2, 3].map(() => withdrawFromWallet(sql, owner, walletId, { amount: 150, requestId }).catch(() => {})));
  await withdrawFromWallet(sql, owner, walletId, { amount: 150, requestId });
  assert.deepEqual(await balances(), [75_000, 25_000]);
  assert.equal((await walletDetail(sql, owner, walletId)).history.length, 2);

  await withdrawFromWallet(sql, owner, walletId, { amount: 250, requestId: randomUUID() });
  await archiveWallet(sql, owner, walletId);
  assert.deepEqual(await balances(), [100_000, 0]);
});
