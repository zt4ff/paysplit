import type { Sql } from "postgres";

export const CASH_FLOW_MONTHS = 9;

type Row = { month: string; pay_ins: string; wallets: string; beneficiaries: string };

/**
 * Money per Lagos calendar month for the last nine months, read from the ledger:
 * what was paid in, what was moved into wallets and what left to beneficiaries.
 * A returned transfer is taken off the month it came back in, never below zero.
 */
export async function cashFlow(sql: Sql, userId: string, now = new Date()) {
  const rows = await sql<Row[]>`
    WITH months AS (
      SELECT generate_series(
        date_trunc('month', ${now}::timestamptz AT TIME ZONE 'Africa/Lagos') - make_interval(months => ${CASH_FLOW_MONTHS - 1}),
        date_trunc('month', ${now}::timestamptz AT TIME ZONE 'Africa/Lagos'),
        interval '1 month'
      ) AS month
    ), moved AS (
      SELECT date_trunc('month', t.created_at AT TIME ZONE 'Africa/Lagos') AS month, t.kind, a.kind AS account, SUM(e.amount_kobo) AS kobo
      FROM ledger_transactions t
      JOIN ledger_entries e ON e.transaction_id = t.id
      JOIN ledger_accounts a ON a.id = e.account_id AND a.user_id = ${userId}
      WHERE t.user_id = ${userId}
        AND t.created_at >= (date_trunc('month', ${now}::timestamptz AT TIME ZONE 'Africa/Lagos') - make_interval(months => ${CASH_FLOW_MONTHS - 1})) AT TIME ZONE 'Africa/Lagos'
      GROUP BY 1, 2, 3
    )
    SELECT to_char(m.month, 'YYYY-MM') AS month,
      COALESCE(SUM(d.kobo) FILTER (WHERE d.kind = 'pay_in' AND d.account = 'collection'), 0)::text AS pay_ins,
      COALESCE(SUM(d.kobo) FILTER (WHERE d.kind = 'wallet_allocation' AND d.account = 'wallet'), 0)::text AS wallets,
      GREATEST(COALESCE(-SUM(d.kobo) FILTER (WHERE d.kind IN ('payout', 'payout_reversal')), 0), 0)::text AS beneficiaries
    FROM months m LEFT JOIN moved d ON d.month = m.month
    GROUP BY m.month ORDER BY m.month
  `;
  const months = rows.map((row) => ({ month: row.month, payInsKobo: row.pay_ins, walletsKobo: row.wallets, beneficiariesKobo: row.beneficiaries }));
  const current = BigInt(months[months.length - 1].payInsKobo);
  const previous = BigInt(months[months.length - 2].payInsKobo);
  return {
    months,
    payInsThisMonthKobo: current.toString(),
    // Whole percent against last month; null when there is nothing to compare with.
    changePercent: previous > BigInt(0) ? Number(((current - previous) * BigInt(100)) / previous) : null,
  };
}
