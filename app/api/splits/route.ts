import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { setupUnauthorized, signedInSetupUser } from "@/lib/setup-server";

export async function GET() {
  try {
    const user = await signedInSetupUser();
    if (!user) return setupUnauthorized();
    const rows = await sql<{ run_id: string; trigger: string; base_amount_kobo: string; run_created_at: Date; id: string; rule_name: string; destination_type: string; destination_name: string; category: string; amount_kobo: string; fee_kobo: string; status: string; reason: string | null }[]>`
      SELECT r.id AS run_id, r.trigger, r.base_amount_kobo, r.created_at AS run_created_at,
        i.id, i.rule_name, CASE WHEN i.wallet_id IS NULL THEN 'beneficiary' ELSE 'wallet' END AS destination_type,
        COALESCE(w.name, b.account_name) AS destination_name, COALESCE(w.category, b.category) AS category,
        i.amount_kobo, i.fee_kobo, i.status, i.reason
      FROM split_runs r
      JOIN split_run_items i ON i.run_id = r.id
      JOIN split_rules sr ON sr.id = i.rule_id
      LEFT JOIN wallets w ON w.id = i.wallet_id
      LEFT JOIN beneficiaries b ON b.id = i.beneficiary_id
      WHERE r.user_id = ${user.id}
      ORDER BY r.created_at DESC, r.id, sr.priority, i.id
      LIMIT 200
    `;
    const runs = new Map<string, { id: string; trigger: string; baseAmountKobo: string; createdAt: Date; items: unknown[] }>();
    for (const row of rows) {
      if (!runs.has(row.run_id)) runs.set(row.run_id, { id: row.run_id, trigger: row.trigger, baseAmountKobo: String(row.base_amount_kobo), createdAt: row.run_created_at, items: [] });
      runs.get(row.run_id)!.items.push({
        id: row.id, ruleName: row.rule_name, destinationType: row.destination_type, destinationName: row.destination_name, category: row.category,
        amountKobo: String(row.amount_kobo), feeKobo: String(row.fee_kobo), status: row.status, reason: row.reason,
      });
    }
    return NextResponse.json({ runs: [...runs.values()] }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "We could not load your splits." }, { status: 500 });
  }
}
