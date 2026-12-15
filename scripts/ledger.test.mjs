import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import test, { after, before } from "node:test";
import postgres from "postgres";
import { LedgerError, postLedgerTransactionNow, systemLedgerAccountId } from "../lib/ledger.ts";
import { formatKobo, nairaToKobo, percentToBasisPoints } from "../lib/money.ts";

test("money converts naira to whole kobo and refuses fractions of a kobo", () => {
  assert.equal(nairaToKobo(0.1 + 0.2), 30n);
  assert.equal(nairaToKobo(600000), 60000000n);
  assert.equal(nairaToKobo(1234.56), 123456n);
  assert.throws(() => nairaToKobo(1.005), RangeError);
  assert.throws(() => nairaToKobo(Number.NaN), RangeError);
  assert.equal(percentToBasisPoints(12.5), 1250);
  assert.throws(() => percentToBasisPoints(100.01), RangeError);
  assert.throws(() => percentToBasisPoints(33.333), RangeError);
  assert.equal(formatKobo(123456789n), "₦1,234,567.89");
  assert.equal(formatKobo(-5n), "-₦0.05");
});

// Never point this at a real database: the ledger is append-only, so test rows cannot be removed.
const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a disposable Postgres database";
let sql;
let userId;
let collection;
let wallet;
let funding;

async function balance(accountId) {
  const [row] = await sql`SELECT balance_kobo FROM ledger_accounts WHERE id = ${accountId}`;
  return BigInt(row.balance_kobo);
}

before(async () => {
  if (!url) return;
  const migrate = spawnSync(process.execPath, ["scripts/migrate-auth.mjs"], { env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url }, encoding: "utf8" });
  assert.equal(migrate.status, 0, migrate.stderr);
  sql = postgres(url, { max: 10, onnotice: () => {} });
  userId = randomUUID();
  await sql`INSERT INTO users (id, first_name, last_name, email, password_hash) VALUES (${userId}, 'Test', 'User', ${`${userId}@example.com`}, 'x')`;
  [collection] = await sql`INSERT INTO ledger_accounts (user_id, kind) VALUES (${userId}, 'collection') RETURNING id`;
  const [walletRow] = await sql`INSERT INTO wallets (user_id, name, category, accent_color) VALUES (${userId}, 'Rent', 'Savings', 'Green') RETURNING id`;
  [wallet] = await sql`INSERT INTO ledger_accounts (user_id, kind, wallet_id) VALUES (${userId}, 'wallet', ${walletRow.id}) RETURNING id`;
  funding = await systemLedgerAccountId(sql, "external_funding");
});

after(async () => { await sql?.end(); });

const payIn = (key, amount) => ({
  userId, kind: "pay_in", idempotencyKey: key,
  entries: [{ accountId: collection.id, amountKobo: amount }, { accountId: funding, amountKobo: -amount }],
});
const allocate = (key, amount) => ({
  userId, kind: "wallet_allocation", idempotencyKey: key,
  entries: [{ accountId: collection.id, amountKobo: -amount }, { accountId: wallet.id, amountKobo: amount }],
});

test("the migration statement splitter keeps function bodies whole", async () => {
  const migration = await readFile(new URL("../db/migrations/006_ledger.sql", import.meta.url), "utf8");
  const statements = migration.match(/(?:\$\$[\s\S]*?\$\$|--[^\n]*|[^;$-]|[$-])+/g).map((statement) => statement.trim()).filter(Boolean);
  assert.equal(statements.filter((statement) => statement.includes("CREATE OR REPLACE FUNCTION")).length, 3);
  assert.ok(statements.every((statement) => (statement.match(/\$\$/g) ?? []).length % 2 === 0));
});

test("a pay-in and an allocation move money without creating or losing any", { skip }, async () => {
  const fundingBefore = await balance(funding);
  const first = await postLedgerTransactionNow(sql, payIn(`${userId}:payin`, 60000000n));
  assert.equal(first.replayed, false);
  await postLedgerTransactionNow(sql, allocate(`${userId}:alloc`, 20000000n));
  assert.equal(await balance(collection.id), 40000000n);
  assert.equal(await balance(wallet.id), 20000000n);
  assert.equal(await balance(funding), fundingBefore - 60000000n);
  const [{ total }] = await sql`SELECT COALESCE(SUM(balance_kobo), 0) AS total FROM ledger_accounts`;
  assert.equal(BigInt(total), 0n);
  const [{ drift }] = await sql`
    SELECT COUNT(*) AS drift FROM ledger_accounts a
    WHERE a.balance_kobo <> (SELECT COALESCE(SUM(e.amount_kobo), 0) FROM ledger_entries e WHERE e.account_id = a.id)
  `;
  assert.equal(Number(drift), 0);
});

test("posting the same idempotency key again does not move money twice", { skip }, async () => {
  const before = await balance(collection.id);
  const replays = await Promise.all(Array.from({ length: 8 }, () => postLedgerTransactionNow(sql, payIn(`${userId}:retry`, 500n))));
  assert.equal(replays.filter((result) => !result.replayed).length, 1);
  assert.equal(new Set(replays.map((result) => result.id)).size, 1);
  assert.equal(await balance(collection.id), before + 500n);
  await assert.rejects(postLedgerTransactionNow(sql, payIn(`${userId}:retry`, 501n)), (error) => error instanceof LedgerError && error.code === "idempotency_mismatch");
  assert.equal(await balance(collection.id), before + 500n);
});

test("an account cannot be overdrawn, even by concurrent postings", { skip }, async () => {
  const available = await balance(collection.id);
  const results = await Promise.allSettled(Array.from({ length: 6 }, (_, index) => postLedgerTransactionNow(sql, allocate(`${userId}:drain:${index}`, available))));
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.ok(results.filter((result) => result.status === "rejected").every((result) => result.reason.code === "insufficient_funds"));
  assert.equal(await balance(collection.id), 0n);
  const [{ count }] = await sql`SELECT COUNT(*) AS count FROM ledger_transactions WHERE idempotency_key LIKE ${`${userId}:drain:%`}`;
  assert.equal(Number(count), 1);
});

test("unbalanced or rewritten ledger rows are refused by the database itself", { skip }, async () => {
  await assert.rejects(postLedgerTransactionNow(sql, { ...payIn(`${userId}:bad`, 5n), entries: [{ accountId: collection.id, amountKobo: 5n }, { accountId: funding, amountKobo: -4n }] }), (error) => error.code === "unbalanced");
  await assert.rejects(sql.begin(async (transaction) => {
    const [row] = await transaction`INSERT INTO ledger_transactions (user_id, kind, idempotency_key, fingerprint) VALUES (${userId}, 'pay_in', ${`${userId}:raw`}, ${"0".repeat(64)}) RETURNING id`;
    await transaction`INSERT INTO ledger_entries (transaction_id, account_id, amount_kobo) VALUES (${row.id}, ${collection.id}, 700)`;
  }), /not balanced/);
  await assert.rejects(sql`INSERT INTO ledger_transactions (user_id, kind, idempotency_key, fingerprint) VALUES (${userId}, 'pay_in', ${`${userId}:empty`}, ${"0".repeat(64)})`, /not balanced/);
  await assert.rejects(sql`UPDATE ledger_entries SET amount_kobo = 1 WHERE account_id = ${collection.id}`, /append-only/);
  await assert.rejects(sql`DELETE FROM ledger_transactions WHERE user_id = ${userId}`, /append-only/);
});
