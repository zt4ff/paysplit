import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import test, { after, before } from "node:test";
import postgres from "postgres";
import { DestinationError } from "../lib/destinations.ts";
import { encryptAccountNumber } from "../lib/field-crypto.ts";
import { recordTopUps } from "../lib/pay-ins.ts";
import { applyTransfer, createSplitRun } from "../lib/splits.ts";
import { koboToDecimal, listTransactions, receiptHtml, salaryStatement, statementCsv, transactionDetail } from "../lib/transactions.ts";

process.env.AUTH_SECRET ||= "test-secret-test-secret-test-secret-test";

// Never point this at a real database: the ledger is append-only, so test rows cannot be removed.
const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a disposable Postgres database";
let sql;

before(async () => {
  if (!url) return;
  const migrate = spawnSync(process.execPath, ["scripts/migrate-auth.mjs"], { env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url }, encoding: "utf8" });
  assert.equal(migrate.status, 0, migrate.stderr);
  sql = postgres(url, { max: 8, onnotice: () => {} });
});
after(async () => { await sql?.end(); });

/** ₦5,000 paid in, then split: 40% to a wallet and a fixed ₦1,000 bank transfer that is still pending. */
async function scenario(ruleName = "Rent") {
  const userId = randomUUID();
  await sql`INSERT INTO users (id, first_name, last_name, email, password_hash) VALUES (${userId}, 'Txn', 'Test', ${`${userId}@example.com`}, 'x')`;
  await sql`INSERT INTO ledger_accounts (user_id, kind) VALUES (${userId}, 'collection')`;
  await sql`INSERT INTO collection_accounts (user_id, provider_reference, provider_wallet_id, account_name, bank_accounts) VALUES (${userId}, ${`paysplit-${userId}`}, ${randomUUID()}, 'Txn Test', '[]')`;
  await sql`INSERT INTO kyc_onboarding (user_id, profile_status, identity_status, liveness_status, kyc_status) VALUES (${userId}, 'completed', 'mock_passed', 'passed', 'completed')`;
  const [wallet] = await sql`INSERT INTO wallets (user_id, name, category, accent_color) VALUES (${userId}, 'Holiday', 'Travel', 'Green') RETURNING id`;
  await sql`INSERT INTO ledger_accounts (user_id, kind, wallet_id) VALUES (${userId}, 'wallet', ${wallet.id})`;
  const [beneficiary] = await sql`
    INSERT INTO beneficiaries (user_id, bank_name, account_name, account_number_last4, account_number_encrypted, category)
    VALUES (${userId}, 'GTBank', 'Landlord', '6789', ${encryptAccountNumber("0123456789")}, 'Other') RETURNING id`;
  await sql`INSERT INTO split_rules (user_id, name, priority, wallet_id, method, percent_bps) VALUES (${userId}, 'Save 40%', 1, ${wallet.id}, 'percentage', 4000)`;
  await sql`INSERT INTO split_rules (user_id, name, priority, beneficiary_id, method, amount_kobo) VALUES (${userId}, ${ruleName}, 2, ${beneficiary.id}, 'fixed_amount', 100000)`;
  await recordTopUps(sql, userId, [{ id: randomUUID(), type: "TopUp", amount: 500_000, fee: 0, reference: `va-${randomUUID()}`, createdAt: new Date().toISOString(), sender: { accountName: "Acme Ltd", bankCode: "058", accountNumber: "0000001234" } }]);
  const [{ id: payInId }] = await sql`SELECT id FROM pay_ins WHERE user_id = ${userId}`;
  await createSplitRun(sql, userId, payInId, "pay_in");
  const [{ transfer_reference: reference }] = await sql`SELECT transfer_reference FROM split_run_items WHERE user_id = ${userId} AND beneficiary_id IS NOT NULL`;
  return { userId, reference };
}
const list = async (userId, filters = {}) => (await listTransactions(sql, userId, filters)).transactions;
const shape = (rows) => rows.map((row) => [row.type, row.direction, row.amountKobo, row.status]).sort();

test("history shows every movement once with its direction, amount and transfer status", { skip }, async () => {
  const { userId, reference } = await scenario();
  assert.deepEqual(shape(await list(userId)), [["Bank transfer", "out", "-100000", "pending"], ["Pay-in", "in", "500000", "completed"], ["To wallet", "internal", "200000", "completed"]]);
  const transfer = (await list(userId, { type: "transfer" }))[0];
  assert.equal(transfer.counterparty, "Landlord · GTBank ••••6789");
  assert.equal((await list(userId, { type: "pay_in" }))[0].counterparty, "Acme Ltd");

  // The bank refuses the transfer: the original shows as failed and the money coming back is its own row.
  await applyTransfer(sql, { id: randomUUID(), reference, status: "Failed", fee: 0, failureReason: "Account closed" });
  assert.deepEqual(shape(await list(userId, { type: "transfer" })), [["Bank transfer", "out", "-100000", "failed"], ["Refund", "in", "100000", "completed"]]);
  assert.deepEqual(shape(await list(userId, { status: "failed" })), [["Bank transfer", "out", "-100000", "failed"]]);
  assert.equal((await list(userId, { status: "pending" })).length, 0);
});

test("filters, search and paging narrow the list", { skip }, async () => {
  const { userId } = await scenario();
  assert.deepEqual((await list(userId, { type: "wallet" })).map((row) => row.counterparty), ["Holiday"]);
  assert.deepEqual((await list(userId, { q: "landlord" })).map((row) => row.type), ["Bank transfer"]);
  assert.deepEqual((await list(userId, { q: "acme" })).map((row) => row.type), ["Pay-in"]);
  const [first] = await list(userId);
  assert.deepEqual((await list(userId, { q: first.reference.toLowerCase() })).map((row) => row.id), [first.id]);
  // "%" and "_" are searched for as typed, not as wildcards.
  assert.equal((await list(userId, { q: "%" })).length, 1);
  assert.equal((await list(userId, { q: "_" })).length, 0);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());
  assert.equal((await list(userId, { from: today, to: today })).length, 3);
  assert.equal((await list(userId, { to: "2000-01-01" })).length, 0);
  assert.equal((await list(userId, { from: "2999-01-01" })).length, 0);
  for (const filters of [{ from: "yesterday" }, { to: "2026-13-45" }, { from: "2026-02-02", to: "2026-02-01" }]) {
    await assert.rejects(listTransactions(sql, userId, filters), DestinationError);
  }
  const page = await listTransactions(sql, userId, { page: "2" });
  assert.deepEqual([page.total, page.transactions.length, page.page], [3, 0, 2]);
  // Unknown filter values fall back to "all" rather than reaching the query.
  assert.equal((await list(userId, { type: "'; DROP TABLE users; --", status: "nope", page: "abc" })).length, 3);
});

test("one user can never read another's transactions, receipt or statement", { skip }, async () => {
  const owner = await scenario();
  const stranger = await scenario();
  const [row] = await list(owner.userId);
  assert.equal(await transactionDetail(sql, stranger.userId, row.id), null);
  assert.equal(await transactionDetail(sql, owner.userId, "not-an-id"), null);
  const mine = new Set((await list(owner.userId)).map((item) => item.id));
  assert.ok((await list(stranger.userId)).every((item) => !mine.has(item.id)));
  const statement = await salaryStatement(sql, stranger.userId, {});
  assert.ok(statement.lines.every((line) => !mine.has(line.id)));
});

test("the statement's running balance always ends at the salary account balance", { skip }, async () => {
  const { userId, reference } = await scenario();
  await applyTransfer(sql, { id: randomUUID(), reference, status: "Succeeded", fee: 2500 });
  const statement = await salaryStatement(sql, userId, {});
  const [{ balance_kobo: balance }] = await sql`SELECT balance_kobo FROM ledger_accounts WHERE user_id = ${userId} AND kind = 'collection'`;
  // ₦5,000 in, ₦2,000 to the wallet, ₦1,000 transfer and its ₦25 fee out.
  assert.deepEqual(statement.lines.map((line) => [line.type, line.amountKobo, line.balanceKobo]), [
    ["Pay-in", "500000", "500000"], ["To wallet", "-200000", "300000"], ["Bank transfer", "-100000", "200000"], ["Transfer fee", "-2500", "197500"],
  ]);
  assert.deepEqual([statement.openingKobo, statement.closingKobo, String(balance)], ["0", "197500", "197500"]);

  // A period with nothing in it carries the balance: nothing before the first movement, everything after the last.
  const before = await salaryStatement(sql, userId, { to: "2000-01-01" });
  assert.deepEqual([before.openingKobo, before.closingKobo, before.lines.length], ["0", "0", 0]);
  const afterwards = await salaryStatement(sql, userId, { from: "2999-01-01" });
  assert.deepEqual([afterwards.openingKobo, afterwards.closingKobo, afterwards.lines.length], ["197500", "197500", 0]);

  const csv = statementCsv(statement).split("\r\n");
  assert.equal(csv.length, 8);
  assert.match(csv[1], /"Opening balance",,,0\.00$/);
  assert.match(csv[2], /"Pay-in","Pay-in from Acme Ltd",5000\.00,,5000\.00$/);
  assert.match(csv[5], /"Transfer fee","Transfer fee",,25\.00,1975\.00$/);
  assert.match(csv[6], /"Closing balance",,,1975\.00$/);
});

test("text a user typed cannot run as a spreadsheet formula or as markup in a receipt", { skip }, async () => {
  const { userId } = await scenario('=HYPERLINK("http://x") <script>alert(1)</script>');
  const [transfer] = await list(userId, { type: "transfer" });
  const csv = statementCsv(await salaryStatement(sql, userId, {}));
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"") <script>alert(1)</script>"`));
  const detail = await transactionDetail(sql, userId, transfer.id);
  assert.deepEqual(detail.entries, [{ account: "Salary account", amountKobo: "-100000" }, { account: "Outgoing bank transfer", amountKobo: "100000" }]);
  const html = receiptHtml(detail, "Txn <b>Test</b>");
  assert.ok(!html.includes("<script>alert") && !html.includes("<b>Test"));
  assert.ok(html.includes("₦1,000.00") && html.includes(detail.reference));
});

test("kobo is written as exact decimals", () => {
  assert.deepEqual(["0", "5", "-150075", "123456789012345678"].map(koboToDecimal), ["0.00", "0.05", "-1500.75", "1234567890123456.78"]);
});
