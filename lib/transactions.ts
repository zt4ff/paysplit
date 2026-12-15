import type { PendingQuery, Row as SqlRow, Sql } from "postgres";

type Fragment = PendingQuery<SqlRow[]>;
import { DestinationError, isId } from "./destinations.ts";

export const TRANSACTION_TYPES = ["all", "pay_in", "wallet", "transfer"] as const;
export const TRANSACTION_STATUSES = ["all", "completed", "pending", "failed", "reversed"] as const;
const PAGE_SIZE = 20;
const STATEMENT_ROWS = 5000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

type Row = {
  id: string; kind: string; description: string; created_at: Date; is_fee: boolean; status: string; net_kobo: string; moved_kobo: string;
  reason: string | null; transfer_reference: string | null; trigger: string | null; wallet_name: string | null;
  account_name: string | null; bank_name: string | null; account_number_last4: string | null; sender_name: string | null; provider_reference: string | null;
};

export const transactionReference = (id: string) => `TXN-${id.slice(0, 8).toUpperCase()}`;

function typeLabel(row: Pick<Row, "kind" | "is_fee">) {
  if (row.is_fee) return "Transfer fee";
  return { pay_in: "Pay-in", wallet_allocation: "To wallet", wallet_withdrawal: "From wallet", payout: "Bank transfer", payout_reversal: "Refund" }[row.kind] ?? row.kind;
}

function present(row: Row) {
  const net = BigInt(row.net_kobo);
  return {
    id: row.id, reference: transactionReference(row.id), kind: row.kind, type: typeLabel(row), description: row.description, date: row.created_at, status: row.status,
    // Signed when money entered or left PaySplit; unsigned when it only moved between the salary account and a wallet.
    amountKobo: net === BigInt(0) ? String(row.moved_kobo) : net.toString(),
    direction: net === BigInt(0) ? "internal" as const : net > BigInt(0) ? "in" as const : "out" as const,
    counterparty: row.kind === "pay_in" ? row.sender_name ?? "Bank transfer"
      : row.wallet_name ?? (row.account_name ? `${row.account_name} · ${row.bank_name} ••••${row.account_number_last4}` : "Salary account"),
    reason: row.reason, transferReference: row.transfer_reference, providerReference: row.provider_reference, trigger: row.trigger,
  };
}
export type TransactionSummary = ReturnType<typeof present>;

// Local days are Lagos days: that is where salaries are paid.
function day(value: unknown, label: string) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !DAY.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) throw new DestinationError(`Enter the ${label} date as YYYY-MM-DD.`);
  return value;
}

function range(filters: Record<string, unknown>) {
  const from = day(filters.from, "start");
  const to = day(filters.to, "end");
  if (from && to && from > to) throw new DestinationError("The start date must be on or before the end date.");
  return { from, to };
}

function rows(sql: Sql, userId: string, where: Fragment, tail: Fragment) {
  return sql<(Row & { total: number })[]>`
    SELECT * , COUNT(*) OVER ()::int AS total FROM (
      SELECT t.id, t.kind, t.description, t.created_at, t.idempotency_key LIKE '%:fee' AS is_fee,
        CASE WHEN t.kind = 'payout' AND t.idempotency_key NOT LIKE '%:fee' THEN COALESCE(i.status, 'completed') ELSE 'completed' END AS status,
        own.net_kobo, own.moved_kobo, CASE WHEN t.kind = 'payout' THEN i.reason END AS reason, i.transfer_reference, r.trigger,
        w.name AS wallet_name, b.account_name, b.bank_name, b.account_number_last4, p.sender_name, p.provider_reference
      FROM ledger_transactions t
      JOIN LATERAL (
        SELECT COALESCE(SUM(e.amount_kobo), 0) AS net_kobo, COALESCE(SUM(e.amount_kobo) FILTER (WHERE e.amount_kobo > 0), 0) AS moved_kobo
        FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
        WHERE e.transaction_id = t.id AND a.user_id = t.user_id
      ) own ON TRUE
      LEFT JOIN split_run_items i ON i.id::text = t.metadata ->> 'itemId' AND i.user_id = t.user_id
      LEFT JOIN split_runs r ON r.id = i.run_id
      LEFT JOIN wallets w ON w.id::text = COALESCE(i.wallet_id::text, t.metadata ->> 'walletId') AND w.user_id = t.user_id
      LEFT JOIN beneficiaries b ON b.id = i.beneficiary_id
      LEFT JOIN pay_ins p ON p.ledger_transaction_id = t.id
      WHERE t.user_id = ${userId}
    ) x WHERE TRUE ${where} ${tail}
  `;
}

export async function listTransactions(sql: Sql, userId: string, filters: Record<string, unknown>) {
  const type = TRANSACTION_TYPES.find((item) => item === filters.type) ?? "all";
  const status = TRANSACTION_STATUSES.find((item) => item === filters.status) ?? "all";
  const { from, to } = range(filters);
  const search = typeof filters.q === "string" ? filters.q.trim().slice(0, 80) : "";
  const page = Math.min(10_000, Math.max(1, Math.floor(Number(filters.page)) || 1));
  const like = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
  const kinds = { pay_in: ["pay_in"], wallet: ["wallet_allocation", "wallet_withdrawal"], transfer: ["payout", "payout_reversal"] };

  const where = sql`
    ${type === "all" ? sql`` : sql`AND kind IN ${sql(kinds[type])}`}
    ${status === "all" ? sql`` : sql`AND status = ${status}`}
    ${from ? sql`AND created_at >= ${from}::date::timestamp AT TIME ZONE 'Africa/Lagos'` : sql``}
    ${to ? sql`AND created_at < (${to}::date + 1)::timestamp AT TIME ZONE 'Africa/Lagos'` : sql``}
    ${search ? sql`AND (description ILIKE ${like} OR wallet_name ILIKE ${like} OR account_name ILIKE ${like} OR sender_name ILIKE ${like}
      OR 'TXN-' || LEFT(id::text, 8) ILIKE ${like})` : sql``}
  `;
  const fetch = (offset: number, limit: number) => rows(sql, userId, where, sql`ORDER BY created_at DESC, id LIMIT ${limit} OFFSET ${offset}`);
  const found = await fetch((page - 1) * PAGE_SIZE, PAGE_SIZE);
  // A page past the end has no row to carry the count.
  const total = found[0]?.total ?? (page > 1 ? (await fetch(0, 1))[0]?.total ?? 0 : 0);
  return { transactions: found.map(present), total, page, pageSize: PAGE_SIZE };
}

/** One transaction with both sides of its ledger posting, for the detail view and the receipt. */
export async function transactionDetail(sql: Sql, userId: string, transactionId: string) {
  if (!isId(transactionId)) return null;
  const [row] = await rows(sql, userId, sql`AND id = ${transactionId}`, sql``);
  if (!row) return null;
  const entries = await sql<{ kind: string; wallet_name: string | null; amount_kobo: string }[]>`
    SELECT a.kind, w.name AS wallet_name, e.amount_kobo
    FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id LEFT JOIN wallets w ON w.id = a.wallet_id
    WHERE e.transaction_id = ${transactionId} ORDER BY e.amount_kobo
  `;
  const labels: Record<string, string> = { collection: "Salary account", external_funding: "Incoming bank transfer", external_payout: "Outgoing bank transfer" };
  return {
    ...present(row),
    entries: entries.map((entry) => ({ account: entry.wallet_name ? `${entry.wallet_name} wallet` : labels[entry.kind] ?? entry.kind, amountKobo: String(entry.amount_kobo) })),
  };
}

/** Every movement on the salary account in a period, oldest first, with the balance after each one. */
export async function salaryStatement(sql: Sql, userId: string, filters: Record<string, unknown>) {
  const { from, to } = range(filters);
  const [account] = await sql<{ id: string }[]>`SELECT id FROM ledger_accounts WHERE user_id = ${userId} AND kind = 'collection'`;
  if (!account) return { from, to, openingKobo: "0", closingKobo: "0", lines: [], truncated: false };
  const lines = await sql<{ id: string; kind: string; is_fee: boolean; description: string; created_at: Date; amount_kobo: string; balance_kobo: string }[]>`
    SELECT * FROM (
      SELECT t.id, t.kind, t.idempotency_key LIKE '%:fee' AS is_fee, t.description, t.created_at, e.amount_kobo, e.id AS entry_id,
        SUM(e.amount_kobo) OVER (ORDER BY e.id) AS balance_kobo
      FROM ledger_entries e JOIN ledger_transactions t ON t.id = e.transaction_id
      WHERE e.account_id = ${account.id}
    ) x
    WHERE TRUE ${from ? sql`AND created_at >= ${from}::date::timestamp AT TIME ZONE 'Africa/Lagos'` : sql``}
      ${to ? sql`AND created_at < (${to}::date + 1)::timestamp AT TIME ZONE 'Africa/Lagos'` : sql``}
    ORDER BY entry_id LIMIT ${STATEMENT_ROWS + 1}
  `;
  const truncated = lines.length > STATEMENT_ROWS;
  const shown = lines.slice(0, STATEMENT_ROWS);
  let openingKobo = "0";
  if (shown.length) openingKobo = (BigInt(shown[0].balance_kobo) - BigInt(shown[0].amount_kobo)).toString();
  else if (from) {
    const [{ balance }] = await sql<{ balance: string }[]>`
      SELECT COALESCE(SUM(amount_kobo), 0) AS balance FROM ledger_entries
      WHERE account_id = ${account.id} AND created_at < ${from}::date::timestamp AT TIME ZONE 'Africa/Lagos'
    `;
    openingKobo = String(balance);
  }
  return {
    from, to, openingKobo, closingKobo: shown.length ? String(shown[shown.length - 1].balance_kobo) : openingKobo, truncated,
    lines: shown.map((line) => ({ id: line.id, reference: transactionReference(line.id), type: typeLabel(line), description: line.description, date: line.created_at, amountKobo: String(line.amount_kobo), balanceKobo: String(line.balance_kobo) })),
  };
}

/** Kobo as plain naira digits ("1234.50"), so spreadsheets read it as a number. */
export function koboToDecimal(kobo: string) {
  const value = BigInt(kobo);
  const absolute = value < BigInt(0) ? -value : value;
  return `${value < BigInt(0) ? "-" : ""}${absolute / BigInt(100)}.${(absolute % BigInt(100)).toString().padStart(2, "0")}`;
}

// Text a spreadsheet would run as a formula is prefixed so it stays text.
const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`;
const lagosTime = (date: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" }).format(date);

export function statementCsv(statement: Awaited<ReturnType<typeof salaryStatement>>) {
  const out = [["Date", "Reference", "Type", "Description", "Money in (NGN)", "Money out (NGN)", "Balance (NGN)"].map(cell).join(",")];
  const line = (...cells: string[]) => out.push(cells.map((value, index) => (value === "" || index > 3 ? value : cell(value))).join(","));
  line(statement.from ?? "", "", "", "Opening balance", "", "", koboToDecimal(statement.openingKobo));
  for (const row of statement.lines) {
    const credit = !row.amountKobo.startsWith("-");
    line(lagosTime(row.date), row.reference, row.type, row.description, credit ? koboToDecimal(row.amountKobo) : "", credit ? "" : koboToDecimal(row.amountKobo.slice(1)), koboToDecimal(row.balanceKobo));
  }
  line(statement.to ?? "", "", "", "Closing balance", "", "", koboToDecimal(statement.closingKobo));
  if (statement.truncated) line("", "", "", `Only the first ${STATEMENT_ROWS} movements are included. Choose a shorter period for the rest.`, "", "", "");
  return `\uFEFF${out.join("\r\n")}\r\n`;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const naira = (kobo: string) => `₦${koboToDecimal(kobo.replace("-", "")).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;

export function receiptHtml(detail: NonNullable<Awaited<ReturnType<typeof transactionDetail>>>, accountHolder: string) {
  const status = { completed: "Successful", pending: "Processing", failed: "Failed", reversed: "Returned by the bank" }[detail.status] ?? detail.status;
  const facts: [string, string | null][] = [
    ["Reference", detail.reference], ["Date", `${lagosTime(new Date(detail.date))} (WAT)`], ["Type", detail.type], ["Status", status],
    ["Account holder", accountHolder], [detail.direction === "in" ? "From" : "To", detail.counterparty], ["Description", detail.description],
    ["Bank transfer reference", detail.transferReference ?? detail.providerReference], ["Note", detail.reason],
  ];
  const fact = ([label, value]: [string, string | null]) => value ? `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>` : "";
  const entry = (item: { account: string; amountKobo: string }) => `<tr><th>${escapeHtml(item.account)}</th><td>${item.amountKobo.startsWith("-") ? "−" : "+"}${naira(item.amountKobo)}</td></tr>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PaySplit receipt ${escapeHtml(detail.reference)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;color:#171918;background:#f4f4f4;margin:0;padding:32px 16px}main{max-width:520px;margin:auto;background:#fff;border:1px solid #e4e4e4;border-radius:20px;padding:32px}
h1{font-size:18px;font-weight:600;margin:0}.amount{font-size:34px;font-weight:600;margin:20px 0 4px}.muted{color:#555653;font-size:13px}table{width:100%;border-collapse:collapse;margin-top:20px}
th,td{padding:10px 0;border-top:1px solid #e4e4e4;text-align:left;vertical-align:top}th{font-weight:400;color:#555653;width:45%}td{text-align:right;font-weight:500;overflow-wrap:anywhere}h2{font-size:14px;font-weight:600;margin:28px 0 0}
button{margin-top:28px;width:100%;height:48px;border:0;border-radius:12px;background:#33a7f5;color:#fff;font-size:15px;cursor:pointer}@media print{body{background:#fff;padding:0}main{border:0}button{display:none}}</style></head>
<body><main><h1>PaySplit</h1><p class="muted">Transaction receipt</p><p class="amount">${naira(detail.amountKobo)}</p><p class="muted">${escapeHtml(detail.type)} · ${escapeHtml(status)}</p>
<table>${facts.map(fact).join("")}</table><h2>Ledger record</h2><table>${detail.entries.map(entry).join("")}</table>
<button type="button" onclick="window.print()">Print or save as PDF</button></main></body></html>`;
}
