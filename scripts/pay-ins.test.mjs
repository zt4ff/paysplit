import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import test, { after, before } from "node:test";
import postgres from "postgres";
import { verifyWebhookSignature } from "../lib/hepaid.ts";
import { recordTopUps } from "../lib/pay-ins.ts";

test("webhook signatures are checked against the raw body and a time window", () => {
  const secret = "whsec_test";
  const body = '{"id":"evt_1","type":"wallet.credited"}';
  const now = 1_800_000_000;
  const sign = (t, payload = body, key = secret) => `t=${t},v1=${createHmac("sha256", key).update(`${t}.${payload}`).digest("hex")}`;
  assert.equal(verifyWebhookSignature(body, sign(now), secret, now), true);
  assert.equal(verifyWebhookSignature(body, sign(now - 299), secret, now), true);
  assert.equal(verifyWebhookSignature(body, sign(now - 301), secret, now), false, "too old");
  assert.equal(verifyWebhookSignature(`${body} `, sign(now), secret, now), false, "body changed");
  assert.equal(verifyWebhookSignature(body, sign(now, body, "whsec_other"), secret, now), false, "wrong secret");
  assert.equal(verifyWebhookSignature(body, `t=${now},v1=abc`, secret, now), false);
  assert.equal(verifyWebhookSignature(body, null, secret, now), false);
});

// Never point this at a real database: the ledger is append-only, so test rows cannot be removed.
const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a disposable Postgres database";
let sql;
let userId;
let collection;

const topUp = (amount, fee = 0) => ({
  id: randomUUID(), type: "TopUp", amount, fee, reference: `va-${randomUUID()}`, createdAt: "2026-11-01T15:31:35+00:00",
  sender: { accountName: "ACME LTD", accountNumber: "0123456789", bankCode: "057" },
});
const balance = async () => BigInt((await sql`SELECT balance_kobo FROM ledger_accounts WHERE id = ${collection.id}`)[0].balance_kobo);

before(async () => {
  if (!url) return;
  const migrate = spawnSync(process.execPath, ["scripts/migrate-auth.mjs"], { env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url }, encoding: "utf8" });
  assert.equal(migrate.status, 0, migrate.stderr);
  sql = postgres(url, { max: 10, onnotice: () => {} });
  userId = randomUUID();
  await sql`INSERT INTO users (id, first_name, last_name, email, password_hash) VALUES (${userId}, 'Pay', 'In', ${`${userId}@example.com`}, 'x')`;
  [collection] = await sql`INSERT INTO ledger_accounts (user_id, kind) VALUES (${userId}, 'collection') RETURNING id`;
});
after(async () => { await sql?.end(); });

test("a top-up credits the collection account once, however often it is replayed", { skip }, async () => {
  const salary = topUp(59_100_000, 900_000);
  assert.equal(await recordTopUps(sql, userId, [salary]), 1);
  assert.equal(await recordTopUps(sql, userId, [salary]), 0);
  const replays = await Promise.all(Array.from({ length: 8 }, () => recordTopUps(sql, userId, [salary])));
  assert.equal(replays.reduce((sum, n) => sum + n, 0), 0);
  assert.equal(await balance(), 59_100_000n);
  const rows = await sql`SELECT amount_kobo, fee_kobo, sender_account_last4 FROM pay_ins WHERE user_id = ${userId}`;
  assert.equal(rows.length, 1);
  assert.deepEqual([String(rows[0].amount_kobo), String(rows[0].fee_kobo), rows[0].sender_account_last4], ["59100000", "900000", "6789"]);
});

test("concurrent deliveries of a new top-up record it once; other movements are ignored", { skip }, async () => {
  const start = await balance();
  const bonus = topUp(1_000_000);
  const results = await Promise.all(Array.from({ length: 8 }, () => recordTopUps(sql, userId, [bonus, { ...topUp(500), type: "Withdrawal", amount: -500 }])));
  assert.equal(results.reduce((sum, n) => sum + n, 0), 1);
  assert.equal(await balance(), start + 1_000_000n);
  const [{ total }] = await sql`SELECT COALESCE(SUM(balance_kobo), 0) AS total FROM ledger_accounts`;
  assert.equal(BigInt(total), 0n);
});
