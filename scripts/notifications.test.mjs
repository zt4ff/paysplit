import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import test, { after, before } from "node:test";
import postgres from "postgres";
import { DestinationError } from "../lib/destinations.ts";
import { encryptAccountNumber } from "../lib/field-crypto.ts";
import { deliverEmails, listNotifications, markAllRead, naira, notificationEmail, setEmailNotifications } from "../lib/notifications.ts";
import { recordTopUps } from "../lib/pay-ins.ts";
import { applyTransfer, createSplitRun } from "../lib/splits.ts";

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

/** A verified user with a 40% wallet rule and, optionally, a fixed ₦1,000 bank transfer rule. */
async function account({ transferRule = true, emails = true } = {}) {
  const userId = randomUUID();
  await sql`INSERT INTO users (id, first_name, last_name, email, password_hash, email_notifications) VALUES (${userId}, 'Ada', 'Obi', ${`${userId}@example.com`}, 'x', ${emails})`;
  await sql`INSERT INTO ledger_accounts (user_id, kind) VALUES (${userId}, 'collection')`;
  await sql`INSERT INTO collection_accounts (user_id, provider_reference, provider_wallet_id, account_name, bank_accounts) VALUES (${userId}, ${`paysplit-${userId}`}, ${randomUUID()}, 'Ada Obi', '[]')`;
  await sql`INSERT INTO kyc_onboarding (user_id, profile_status, identity_status, liveness_status, kyc_status) VALUES (${userId}, 'completed', 'mock_passed', 'passed', 'completed')`;
  const [wallet] = await sql`INSERT INTO wallets (user_id, name, category, accent_color) VALUES (${userId}, 'Holiday', 'Travel', 'Green') RETURNING id`;
  await sql`INSERT INTO ledger_accounts (user_id, kind, wallet_id) VALUES (${userId}, 'wallet', ${wallet.id})`;
  await sql`INSERT INTO split_rules (user_id, name, priority, wallet_id, method, percent_bps) VALUES (${userId}, 'Save 40%', 1, ${wallet.id}, 'percentage', 4000)`;
  if (transferRule) {
    const [beneficiary] = await sql`
      INSERT INTO beneficiaries (user_id, bank_name, account_name, account_number_last4, account_number_encrypted, category)
      VALUES (${userId}, 'GTBank', 'Landlord', '6789', ${encryptAccountNumber("0123456789")}, 'Other') RETURNING id`;
    await sql`INSERT INTO split_rules (user_id, name, priority, beneficiary_id, method, amount_kobo) VALUES (${userId}, 'Rent', 2, ${beneficiary.id}, 'fixed_amount', 100000)`;
  }
  return userId;
}
const movement = () => ({ id: randomUUID(), type: "TopUp", amount: 500_000, fee: 0, reference: `va-${randomUUID()}`, createdAt: new Date().toISOString(), sender: { accountName: "Acme Ltd", bankCode: "058", accountNumber: "0000001234" } });
async function payAndSplit(userId, paid = movement()) {
  await recordTopUps(sql, userId, [paid]);
  const [{ id }] = await sql`SELECT id FROM pay_ins WHERE user_id = ${userId} AND provider_movement_id = ${paid.id}`;
  await createSplitRun(sql, userId, id, "pay_in");
  const [item] = await sql`SELECT transfer_reference FROM split_run_items WHERE user_id = ${userId} AND beneficiary_id IS NOT NULL`;
  return { paid, payInId: id, reference: item?.transfer_reference };
}
const kinds = async (userId) => (await sql`SELECT kind FROM notifications WHERE user_id = ${userId} ORDER BY kind`).map((row) => row.kind);
const transfer = (reference, status, failureReason = null) => ({ id: `trf-${reference}`, reference, status, fee: 0, failureReason });

test("a pay-in and a wallet-only split each notify once, however often they are replayed", { skip }, async () => {
  const userId = await account({ transferRule: false });
  const { paid, payInId } = await payAndSplit(userId);
  await recordTopUps(sql, userId, [paid, paid]);
  await createSplitRun(sql, userId, payInId, "manual");
  assert.deepEqual(await kinds(userId), ["pay_in_received", "split_completed"]);
  const { notifications, unread } = await listNotifications(sql, userId);
  assert.equal(unread, 2);
  const byKind = Object.fromEntries(notifications.map((item) => [item.kind, item]));
  assert.equal(byKind.pay_in_received.body, "₦5,000 was paid into your salary account by Acme Ltd.");
  assert.equal(byKind.split_completed.title, "Your salary split is complete");
  assert.equal(byKind.split_completed.body, "We split ₦5,000: ₦2,000 moved to your wallets.");
});

test("a split with a bank transfer is announced only when the transfer has an outcome", { skip }, async () => {
  const userId = await account();
  const { reference } = await payAndSplit(userId);
  assert.deepEqual(await kinds(userId), ["pay_in_received"]);
  await applyTransfer(sql, transfer(reference, "Succeeded"));
  await applyTransfer(sql, transfer(reference, "Succeeded"));
  assert.deepEqual(await kinds(userId), ["pay_in_received", "split_completed"]);
  const [split] = await sql`SELECT title, body FROM notifications WHERE user_id = ${userId} AND kind = 'split_completed'`;
  assert.equal(split.body, "We split ₦5,000: ₦2,000 moved to your wallets, ₦1,000 sent to 1 beneficiary.");

  // The bank sends it back afterwards: a new alert, but the split is not announced twice.
  await applyTransfer(sql, transfer(reference, "Reversed"));
  await applyTransfer(sql, transfer(reference, "Reversed"));
  assert.deepEqual(await kinds(userId), ["pay_in_received", "split_completed", "transfer_returned"]);
});

test("a failed transfer raises its own alert, says the money is back, and is not repeated", { skip }, async () => {
  const userId = await account();
  const { reference } = await payAndSplit(userId);
  await Promise.all([1, 2, 3].map(() => applyTransfer(sql, transfer(reference, "Failed", "Account closed"))));
  assert.deepEqual(await kinds(userId), ["pay_in_received", "split_completed", "transfer_failed"]);
  const rows = await sql`SELECT kind, title, body FROM notifications WHERE user_id = ${userId} AND kind <> 'pay_in_received' ORDER BY kind`;
  assert.equal(rows[0].title, "Your salary split finished with problems");
  assert.match(rows[0].body, /1 transfer did not go through and the money is back in your salary account/);
  assert.equal(rows[1].title, 'Transfer for "Rent" failed');
  assert.equal(rows[1].body, "₦1,000 is back in your salary account. Account closed");
  const [{ balance_kobo: balance }] = await sql`SELECT balance_kobo FROM ledger_accounts WHERE user_id = ${userId} AND kind = 'collection'`;
  assert.equal(String(balance), "300000");
});

test("each email is sent once, retried after a failure, and given up on after five attempts", { skip }, async () => {
  const userId = await account({ transferRule: false });
  await payAndSplit(userId);
  const sent = [];
  const send = async (message) => { sent.push(message); };
  const results = await Promise.all([1, 2, 3].map(() => deliverEmails(sql, send, "https://paysplit.test/", userId)));
  assert.equal(results.reduce((total, result) => total + result.sent, 0), 2);
  assert.equal(sent.length, 2);
  assert.ok(sent.every((message) => message.to === `${userId}@example.com` && message.subject.startsWith("PaySplit: ") && message.text.includes("https://paysplit.test/transactions")));
  assert.deepEqual(await deliverEmails(sql, send, "https://paysplit.test", userId), { sent: 0, failed: 0 });

  const flaky = await account({ transferRule: false });
  await recordTopUps(sql, flaky, [movement()]);
  const broken = async () => { throw new Error("smtp down"); };
  for (let attempt = 1; attempt <= 5; attempt += 1) assert.deepEqual(await deliverEmails(sql, broken, "https://paysplit.test", flaky), { sent: 0, failed: 1 });
  assert.deepEqual(await deliverEmails(sql, send, "https://paysplit.test", flaky), { sent: 0, failed: 0 });
  assert.deepEqual((await sql`SELECT email_status, email_attempts FROM notifications WHERE user_id = ${flaky}`).map((row) => [row.email_status, row.email_attempts]), [["failed", 5]]);

  const recovering = await account({ transferRule: false });
  await recordTopUps(sql, recovering, [movement()]);
  await deliverEmails(sql, broken, "https://paysplit.test", recovering);
  assert.deepEqual(await deliverEmails(sql, send, "https://paysplit.test", recovering), { sent: 1, failed: 0 });
});

test("switching emails off keeps the in-app notification and sends nothing", { skip }, async () => {
  const userId = await account({ transferRule: false });
  assert.deepEqual(await setEmailNotifications(sql, userId, { emailNotifications: false }), { emailNotifications: false });
  await assert.rejects(setEmailNotifications(sql, userId, { emailNotifications: "no" }), DestinationError);
  await payAndSplit(userId);
  const sent = [];
  assert.deepEqual(await deliverEmails(sql, async (message) => { sent.push(message); }, "https://paysplit.test", userId), { sent: 0, failed: 0 });
  assert.equal(sent.length, 0);
  const feed = await listNotifications(sql, userId);
  assert.equal(feed.notifications.length, 2);
  assert.equal(feed.emailNotifications, false);
});

test("reading and marking read stay with the owner", { skip }, async () => {
  const [mine, theirs] = [await account({ transferRule: false }), await account({ transferRule: false })];
  await payAndSplit(mine);
  await payAndSplit(theirs);
  const ids = (feed) => feed.notifications.map((item) => item.id);
  const [myFeed, theirFeed] = [await listNotifications(sql, mine), await listNotifications(sql, theirs)];
  assert.equal(ids(myFeed).some((id) => ids(theirFeed).includes(id)), false);
  assert.deepEqual(await markAllRead(sql, mine), { marked: 2 });
  assert.deepEqual(await markAllRead(sql, mine), { marked: 0 });
  assert.equal((await listNotifications(sql, mine)).unread, 0);
  assert.ok((await listNotifications(sql, mine)).notifications.every((item) => item.read));
  assert.equal((await listNotifications(sql, theirs)).unread, 2);
});

test("money is written exactly and user text cannot become markup in an email", () => {
  assert.deepEqual([naira("0"), naira("5"), naira("100"), naira("123456789"), naira(BigInt("900719925474099312")), naira("-250")], ["₦0", "₦0.05", "₦1", "₦1,234,567.89", "₦9,007,199,254,740,993.12", "-₦2.50"]);
  const email = notificationEmail({ title: 'Transfer for "<img src=x onerror=alert(1)>" failed', body: "<script>alert(1)</script>", href: "/transactions" }, "<b>Ada</b>", "https://paysplit.test/");
  assert.equal(email.html.includes("<script>") || email.html.includes("<img") || email.html.includes("<b>Ada"), false);
  assert.match(email.html, /&lt;script&gt;/);
  assert.match(email.html, /href="https:\/\/paysplit\.test\/transactions"/);
});
