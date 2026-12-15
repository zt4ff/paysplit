import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import test, { after, before } from "node:test";
import postgres from "postgres";
import { DestinationError, archiveWallet, createWallet, listDestinations } from "../lib/destinations.ts";
import { archiveRule, createRule, listRules, reorderRules, setRuleActive, updateRule } from "../lib/rules.ts";
import { recordTopUps } from "../lib/pay-ins.ts";
import { createSplitRun } from "../lib/splits.ts";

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

async function user() {
  const userId = randomUUID();
  await sql`INSERT INTO users (id, first_name, last_name, email, password_hash) VALUES (${userId}, 'Rule', 'Test', ${`${userId}@example.com`}, 'x')`;
  await sql`INSERT INTO ledger_accounts (user_id, kind) VALUES (${userId}, 'collection')`;
  const walletId = await createWallet(sql, userId, { name: "Savings", category: "Savings", accentColor: "Green", targetAmount: null });
  return { userId, walletId };
}
const percent = (walletId, value, name = "Save") => ({ name, destinationType: "wallet", destinationId: walletId, method: "percentage", value });
const fixed = (walletId, value, name = "Fixed") => ({ name, destinationType: "wallet", destinationId: walletId, method: "fixed_amount", value });
const rejects = (promise, status) => assert.rejects(promise, (error) => error instanceof DestinationError && error.status === status);
const names = async (userId) => (await listRules(sql, userId)).rules.map((rule) => rule.name);

test("rules are validated and stored as exact kobo and basis points", { skip }, async () => {
  const { userId, walletId } = await user();
  const stranger = await user();
  await createRule(sql, userId, percent(walletId, 12.5));
  await createRule(sql, userId, fixed(walletId, 1500.75));
  const { rules, activePercentBps, activeFixedKobo } = await listRules(sql, userId);
  assert.deepEqual(rules.map((rule) => [rule.percentBps, rule.amountKobo]), [[1250, null], [null, "150075"]]);
  assert.deepEqual([activePercentBps, activeFixedKobo], [1250, "150075"]);

  for (const value of [0, -1, 100.01, 12.345, Number.NaN, "abc"]) await rejects(createRule(sql, userId, percent(walletId, value)), 400);
  for (const value of [0, -5, 10.001]) await rejects(createRule(sql, userId, fixed(walletId, value)), 400);
  await rejects(createRule(sql, userId, { ...percent(walletId, 5), name: "x" }), 400);
  await rejects(createRule(sql, userId, { ...percent(walletId, 5), method: "everything" }), 400);
  // Someone else's wallet, or a beneficiary id passed as a wallet, is not a destination.
  await rejects(createRule(sql, userId, percent(stranger.walletId, 5)), 404);
  await rejects(createRule(sql, userId, percent(randomUUID(), 5)), 404);
});

test("active percentage rules can never total more than 100%, even when saved at the same time", { skip }, async () => {
  const { userId, walletId } = await user();
  const first = await createRule(sql, userId, percent(walletId, 60, "Rule A"));
  await rejects(createRule(sql, userId, percent(walletId, 40.01, "Rule B")), 409);
  const results = await Promise.allSettled([1, 2, 3, 4].map((n) => createRule(sql, userId, percent(walletId, 25, `Rule C${n}`))));
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal((await listRules(sql, userId)).activePercentBps, 8500);

  await rejects(updateRule(sql, userId, first, percent(walletId, 80, "Rule A")), 409);
  await setRuleActive(sql, userId, first, false);
  const big = await createRule(sql, userId, percent(walletId, 70, "Rule D"));
  await rejects(setRuleActive(sql, userId, first, true), 409);
  await archiveRule(sql, userId, big);
  await setRuleActive(sql, userId, first, true);
  assert.equal((await listRules(sql, userId)).activePercentBps, 8500);
});

test("rules can only be changed by their owner", { skip }, async () => {
  const { userId, walletId } = await user();
  const stranger = await user();
  const id = await createRule(sql, userId, percent(walletId, 10));
  await rejects(updateRule(sql, stranger.userId, id, percent(stranger.walletId, 10)), 404);
  await rejects(setRuleActive(sql, stranger.userId, id, false), 404);
  await rejects(archiveRule(sql, stranger.userId, id), 404);
  await rejects(reorderRules(sql, stranger.userId, [id]), 409);
  assert.deepEqual(await names(stranger.userId), []);
  assert.equal((await listRules(sql, userId)).rules[0].active, true);
});

test("reordering changes which rule is paid first; paused and removed rules are not paid", { skip }, async () => {
  const { userId, walletId } = await user();
  const other = await createWallet(sql, userId, { name: "Trip", category: "Travel", accentColor: "Blue", targetAmount: null });
  const a = await createRule(sql, userId, fixed(walletId, 800, "Rule A"));
  const b = await createRule(sql, userId, fixed(other, 500, "Rule B"));
  const c = await createRule(sql, userId, fixed(other, 100, "Rule C"));
  const d = await createRule(sql, userId, fixed(other, 50, "Rule D"));
  await rejects(reorderRules(sql, userId, [b, a]), 409);
  await rejects(reorderRules(sql, userId, [b, a, c, c]), 400);
  await reorderRules(sql, userId, [b, a, c, d]);
  assert.deepEqual(await names(userId), ["Rule B", "Rule A", "Rule C", "Rule D"]);
  await setRuleActive(sql, userId, c, false);
  await archiveRule(sql, userId, d);
  assert.deepEqual(await names(userId), ["Rule B", "Rule A", "Rule C"]);

  await sql`INSERT INTO collection_accounts (user_id, provider_reference, provider_wallet_id, account_name, bank_accounts) VALUES (${userId}, ${`paysplit-${userId}`}, ${randomUUID()}, 'Rule Test', '[]')`;
  await sql`INSERT INTO kyc_onboarding (user_id, profile_status, identity_status, liveness_status, kyc_status) VALUES (${userId}, 'completed', 'mock_passed', 'passed', 'completed')`;
  await recordTopUps(sql, userId, [{ id: randomUUID(), type: "TopUp", amount: 100_000, fee: 0, reference: `va-${randomUUID()}`, createdAt: new Date().toISOString(), sender: null }]);
  const [{ id: payInId }] = await sql`SELECT id FROM pay_ins WHERE user_id = ${userId}`;
  await createSplitRun(sql, userId, payInId, "pay_in");
  // ₦1,000 in: B (₦500) is now first and is paid; A (₦800) no longer fits; C is paused and D removed.
  const items = await sql`SELECT rule_name, status FROM split_run_items WHERE user_id = ${userId} ORDER BY rule_name`;
  assert.deepEqual(items.map((item) => [item.rule_name, item.status]), [["Rule A", "skipped"], ["Rule B", "completed"]]);

  // A rule that has split money can still be removed, and its history stays.
  await archiveRule(sql, userId, b);
  assert.deepEqual(await names(userId), ["Rule A", "Rule C"]);
  assert.equal((await sql`SELECT COUNT(*)::int AS n FROM split_run_items WHERE user_id = ${userId}`)[0].n, 2);
});

test("a rule cannot be resumed once its destination is removed", { skip }, async () => {
  const { userId, walletId } = await user();
  const id = await createRule(sql, userId, percent(walletId, 10));
  await archiveWallet(sql, userId, walletId);
  assert.equal((await listRules(sql, userId)).rules[0].active, false);
  await rejects(setRuleActive(sql, userId, id, true), 404);
  await rejects(updateRule(sql, userId, id, percent(walletId, 10)), 404);
  assert.equal((await listDestinations(sql, userId)).wallets.length, 0);
});
