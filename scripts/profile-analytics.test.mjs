import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import test, { after, before } from "node:test";
import postgres from "postgres";
import { cashFlow } from "../lib/analytics.ts";
import { DestinationError } from "../lib/destinations.ts";
import { postLedgerTransactionNow, systemLedgerAccountId } from "../lib/ledger.ts";
import { loadProfile, replacePassword, updateName } from "../lib/profile.ts";

// Never point this at a real database: the ledger is append-only, so test rows cannot be removed.
const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a disposable Postgres database";
let sql;

before(async () => {
  if (!url) return;
  const migrate = spawnSync(process.execPath, ["scripts/migrate-auth.mjs"], { env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url }, encoding: "utf8" });
  assert.equal(migrate.status, 0, migrate.stderr);
  sql = postgres(url, { max: 4, onnotice: () => {} });
});
after(async () => { await sql?.end(); });

async function user() {
  const id = randomUUID();
  await sql`INSERT INTO users (id, first_name, last_name, email, password_hash) VALUES (${id}, 'Ada', 'Obi', ${`${id}@example.com`}, 'old-hash')`;
  return id;
}
const session = async (userId) => {
  const hash = randomUUID().replaceAll("-", "").repeat(2);
  await sql`INSERT INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES (${randomUUID()}, ${userId}, ${hash}, NOW() + INTERVAL '1 day')`;
  return hash;
};

test("cash flow groups ledger money by month, nets returned transfers and stays with its owner", { skip }, async () => {
  const userId = await user();
  const [collection] = await sql`INSERT INTO ledger_accounts (user_id, kind) VALUES (${userId}, 'collection') RETURNING id`;
  const [wallet] = await sql`INSERT INTO wallets (user_id, name, category, accent_color) VALUES (${userId}, 'Rainy day', 'Savings', 'Blue') RETURNING id`;
  const [walletAccount] = await sql`INSERT INTO ledger_accounts (user_id, kind, wallet_id) VALUES (${userId}, 'wallet', ${wallet.id}) RETURNING id`;
  const funding = await systemLedgerAccountId(sql, "external_funding");
  const payout = await systemLedgerAccountId(sql, "external_payout");
  const post = (kind, from, to, amount) => postLedgerTransactionNow(sql, { userId, kind, idempotencyKey: randomUUID(), entries: [{ accountId: from, amountKobo: -BigInt(amount) }, { accountId: to, amountKobo: BigInt(amount) }] });
  await post("pay_in", funding, collection.id, 500_000);
  await post("wallet_allocation", collection.id, walletAccount.id, 200_000);
  await post("wallet_withdrawal", walletAccount.id, collection.id, 50_000);
  await post("payout", collection.id, payout, 100_000);
  await post("payout", collection.id, payout, 70_000);
  await post("payout_reversal", payout, collection.id, 70_000);

  // The ledger cannot be backdated, so later months are read by moving "now" forward.
  const lagosMonth = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit" }).format(date);
  const now = new Date();
  const flow = await cashFlow(sql, userId, now);
  assert.equal(flow.months.length, 9);
  assert.deepEqual(flow.months.at(-1), { month: lagosMonth(now), payInsKobo: "500000", walletsKobo: "200000", beneficiariesKobo: "100000" });
  assert.ok(flow.months.slice(0, -1).every((month) => month.payInsKobo === "0" && month.walletsKobo === "0" && month.beneficiariesKobo === "0"));
  assert.deepEqual(flow.months.map((month) => month.month), [...flow.months.map((month) => month.month)].sort());
  assert.equal(flow.payInsThisMonthKobo, "500000");
  assert.equal(flow.changePercent, null);

  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 15));
  const later = await cashFlow(sql, userId, nextMonth);
  assert.equal(later.months.at(-2).payInsKobo, "500000");
  assert.equal(later.months.at(-1).month, lagosMonth(nextMonth));
  assert.equal(later.payInsThisMonthKobo, "0");
  assert.equal(later.changePercent, -100);

  const muchLater = await cashFlow(sql, userId, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 9, 15)));
  assert.ok(muchLater.months.every((month) => month.payInsKobo === "0" && month.walletsKobo === "0"));

  const other = await cashFlow(sql, await user(), now);
  assert.ok(other.months.every((month) => month.payInsKobo === "0" && month.walletsKobo === "0" && month.beneficiariesKobo === "0"));
});

test("profile reads and renames only the signed-in user", { skip }, async () => {
  const [mine, theirs] = [await user(), await user()];
  await sql`INSERT INTO kyc_onboarding (user_id, phone_e164, profile_status, identity_status, liveness_status, kyc_status) VALUES (${mine}, '+2348012345678', 'completed', 'mock_passed', 'passed', 'completed')`;
  await session(mine);
  const profile = await loadProfile(sql, mine);
  assert.deepEqual([profile.firstName, profile.phone, profile.kycStatus, profile.activeSessions], ["Ada", "+2348012345678", "completed", 1]);
  assert.equal((await loadProfile(sql, theirs)).kycStatus, "incomplete");
  assert.equal(await loadProfile(sql, randomUUID()), null);
  assert.equal("passwordHash" in profile || "password_hash" in profile, false);

  assert.deepEqual(await updateName(sql, mine, { firstName: "  Adaeze ", lastName: "Obi  Nwosu" }), { firstName: "Adaeze", lastName: "Obi Nwosu" });
  assert.equal((await loadProfile(sql, theirs)).firstName, "Ada");
  await assert.rejects(updateName(sql, mine, { firstName: "", lastName: "Obi" }), DestinationError);
  await assert.rejects(updateName(sql, mine, { firstName: "x".repeat(81), lastName: "Obi" }), DestinationError);
  await assert.rejects(updateName(sql, mine, { firstName: 7, lastName: "Obi" }), DestinationError);
});

test("changing the password signs out every other device and nobody else", { skip }, async () => {
  const [mine, theirs] = [await user(), await user()];
  const keep = await session(mine);
  await session(mine);
  await session(mine);
  const stranger = await session(theirs);
  assert.deepEqual(await replacePassword(sql, mine, "new-hash", keep), { signedOutSessions: 2 });
  assert.deepEqual((await sql`SELECT token_hash FROM auth_sessions WHERE user_id = ${mine}`).map((row) => row.token_hash.trim()), [keep]);
  assert.equal((await sql`SELECT password_hash FROM users WHERE id = ${mine}`)[0].password_hash, "new-hash");
  assert.equal((await sql`SELECT password_hash FROM users WHERE id = ${theirs}`)[0].password_hash, "old-hash");
  assert.equal((await sql`SELECT COUNT(*)::int AS n FROM auth_sessions WHERE token_hash = ${stranger}`)[0].n, 1);
});
