import type { Sql } from "postgres";
import { DestinationError, isId } from "./destinations.ts";
import { nairaToKobo } from "./money.ts";

type Body = Record<string, unknown>;
const MAX_RULES = 30;

function ruleFields(body: Body) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 2 || name.length > 80) throw new DestinationError("Enter a rule name between 2 and 80 characters.");
  if (body.destinationType !== "wallet" && body.destinationType !== "beneficiary") throw new DestinationError("Choose where the money goes.");
  if (typeof body.destinationId !== "string" || !isId(body.destinationId)) throw new DestinationError("Choose where the money goes.");
  let amountKobo: string | null = null;
  let percentBps: number | null = null;
  if (body.method === "fixed_amount") {
    try {
      const kobo = nairaToKobo(Number(body.value));
      if (kobo <= BigInt(0)) throw new RangeError();
      amountKobo = kobo.toString();
    } catch {
      throw new DestinationError("Enter an amount above zero with at most two decimal places.");
    }
  } else if (body.method === "percentage") {
    // Percentages are kept as whole basis points, so 12.5% is 1250.
    const bps = Math.round(Number(body.value) * 100);
    if (!Number.isFinite(bps) || bps <= 0 || bps > 10000 || Math.abs(bps / 100 - Number(body.value)) > 1e-9) throw new DestinationError("Enter a percentage between 0.01 and 100, with at most two decimal places.");
    percentBps = bps;
  } else {
    throw new DestinationError("Choose a fixed amount or a percentage.");
  }
  return { name, wallet: body.destinationType === "wallet", destinationId: body.destinationId, method: body.method as string, amountKobo, percentBps };
}

type Tx = Sql;

/** Locks the user's rules so two saves cannot both squeeze under the 100% limit. */
async function lockRules(transaction: Tx, userId: string) {
  await transaction`SELECT pg_advisory_xact_lock(hashtextextended(${`split-rules:${userId}`}, 0))`;
}

async function assertDestination(transaction: Tx, userId: string, wallet: boolean, destinationId: string) {
  const rows = wallet
    ? await transaction`SELECT 1 FROM wallets WHERE id = ${destinationId} AND user_id = ${userId} AND archived_at IS NULL`
    : await transaction`SELECT 1 FROM beneficiaries WHERE id = ${destinationId} AND user_id = ${userId} AND archived_at IS NULL`;
  if (!rows.length) throw new DestinationError("That destination no longer exists.", 404);
}

/** Active percentage rules may not promise more than the whole salary. */
async function assertPercentTotal(transaction: Tx, userId: string) {
  const [{ total }] = await transaction<{ total: number }[]>`
    SELECT COALESCE(SUM(percent_bps), 0)::int AS total FROM split_rules WHERE user_id = ${userId} AND active AND archived_at IS NULL AND method = 'percentage'
  `;
  if (total > 10000) throw new DestinationError(`Your active percentage rules would add up to ${total / 100}%. Lower this one or pause another so they total 100% or less.`, 409);
}

export async function createRule(sql: Sql, userId: string, body: Body) {
  const fields = ruleFields(body);
  return sql.begin(async (transaction) => {
    await lockRules(transaction as unknown as Tx, userId);
    await assertDestination(transaction as unknown as Tx, userId, fields.wallet, fields.destinationId);
    const [{ count, next }] = await transaction<{ count: number; next: number }[]>`
      SELECT COUNT(*)::int AS count, COALESCE(MAX(priority), 0)::int + 1 AS next FROM split_rules WHERE user_id = ${userId} AND archived_at IS NULL
    `;
    if (count >= MAX_RULES) throw new DestinationError(`You can have up to ${MAX_RULES} split rules.`);
    const [rule] = await transaction<{ id: string }[]>`
      INSERT INTO split_rules (user_id, name, priority, wallet_id, beneficiary_id, method, amount_kobo, percent_bps)
      VALUES (${userId}, ${fields.name}, ${Math.min(next, 1000)}, ${fields.wallet ? fields.destinationId : null}, ${fields.wallet ? null : fields.destinationId},
        ${fields.method}, ${fields.amountKobo}::bigint, ${fields.percentBps})
      RETURNING id
    `;
    await assertPercentTotal(transaction as unknown as Tx, userId);
    return rule.id;
  });
}

export async function updateRule(sql: Sql, userId: string, ruleId: string, body: Body) {
  const fields = ruleFields(body);
  await sql.begin(async (transaction) => {
    await lockRules(transaction as unknown as Tx, userId);
    await assertDestination(transaction as unknown as Tx, userId, fields.wallet, fields.destinationId);
    const rows = await transaction`
      UPDATE split_rules SET name = ${fields.name}, wallet_id = ${fields.wallet ? fields.destinationId : null}, beneficiary_id = ${fields.wallet ? null : fields.destinationId},
        method = ${fields.method}, amount_kobo = ${fields.amountKobo}::bigint, percent_bps = ${fields.percentBps}, updated_at = NOW()
      WHERE id = ${ruleId} AND user_id = ${userId} AND archived_at IS NULL RETURNING id
    `;
    if (!rows.length) throw new DestinationError("That rule no longer exists.", 404);
    await assertPercentTotal(transaction as unknown as Tx, userId);
  });
}

export async function setRuleActive(sql: Sql, userId: string, ruleId: string, active: unknown) {
  if (typeof active !== "boolean") throw new DestinationError("That request is not valid.");
  await sql.begin(async (transaction) => {
    await lockRules(transaction as unknown as Tx, userId);
    const rows = await transaction`
      UPDATE split_rules r SET active = ${active}, updated_at = NOW()
      WHERE r.id = ${ruleId} AND r.user_id = ${userId} AND r.archived_at IS NULL
        AND (NOT ${active} OR EXISTS (SELECT 1 FROM wallets w WHERE w.id = r.wallet_id AND w.archived_at IS NULL)
          OR EXISTS (SELECT 1 FROM beneficiaries b WHERE b.id = r.beneficiary_id AND b.archived_at IS NULL))
      RETURNING id
    `;
    if (!rows.length) throw new DestinationError("That rule no longer exists, or its destination was removed.", 404);
    if (active) await assertPercentTotal(transaction as unknown as Tx, userId);
  });
}

export async function archiveRule(sql: Sql, userId: string, ruleId: string) {
  const rows = await sql`
    UPDATE split_rules SET archived_at = NOW(), active = FALSE, from_setup = FALSE, updated_at = NOW()
    WHERE id = ${ruleId} AND user_id = ${userId} AND archived_at IS NULL RETURNING id
  `;
  if (!rows.length) throw new DestinationError("That rule no longer exists.", 404);
}

/** Rules run top to bottom; the list is every current rule, in the new order. */
export async function reorderRules(sql: Sql, userId: string, order: unknown) {
  if (!Array.isArray(order) || order.some((id) => typeof id !== "string" || !isId(id)) || new Set(order).size !== order.length) throw new DestinationError("That request is not valid.");
  await sql.begin(async (transaction) => {
    await lockRules(transaction as unknown as Tx, userId);
    const current = await transaction<{ id: string }[]>`SELECT id FROM split_rules WHERE user_id = ${userId} AND archived_at IS NULL`;
    if (current.length !== order.length || current.some((rule) => !order.includes(rule.id))) throw new DestinationError("Your rules changed. Reload and try again.", 409);
    for (const [index, id] of (order as string[]).entries()) {
      await transaction`UPDATE split_rules SET priority = ${index + 1}, updated_at = NOW() WHERE id = ${id} AND user_id = ${userId}`;
    }
  });
}

export async function listRules(sql: Sql, userId: string) {
  const rows = await sql<{ id: string; name: string; method: "fixed_amount" | "percentage"; amount_kobo: string | null; percent_bps: number | null; active: boolean; updated_at: Date; wallet_id: string | null; beneficiary_id: string | null; destination_name: string; category: string }[]>`
    SELECT r.id, r.name, r.method, r.amount_kobo, r.percent_bps, r.active, r.updated_at, r.wallet_id, r.beneficiary_id,
      COALESCE(w.name, b.account_name) AS destination_name, COALESCE(w.category, b.category) AS category
    FROM split_rules r LEFT JOIN wallets w ON w.id = r.wallet_id LEFT JOIN beneficiaries b ON b.id = r.beneficiary_id
    WHERE r.user_id = ${userId} AND r.archived_at IS NULL ORDER BY r.priority, r.created_at, r.id
  `;
  const rules = rows.map((rule) => ({
    id: rule.id, name: rule.name, method: rule.method, amountKobo: rule.amount_kobo === null ? null : String(rule.amount_kobo), percentBps: rule.percent_bps,
    active: rule.active, updatedAt: rule.updated_at, destinationType: rule.wallet_id ? "wallet" as const : "beneficiary" as const,
    destinationId: (rule.wallet_id ?? rule.beneficiary_id) as string, destinationName: rule.destination_name, category: rule.category,
  }));
  const active = rules.filter((rule) => rule.active);
  return {
    rules,
    activePercentBps: active.reduce((sum, rule) => sum + (rule.percentBps ?? 0), 0),
    activeFixedKobo: active.reduce((sum, rule) => sum + BigInt(rule.amountKobo ?? 0), BigInt(0)).toString(),
  };
}
