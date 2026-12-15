import { NextResponse } from "next/server";
import { loadAccounts } from "@/lib/accounts";
import { setupUnauthorized, signedInSetupUser } from "@/lib/setup-server";

export async function GET() {
  try {
    const user = await signedInSetupUser();
    if (!user) return setupUnauthorized();
    return NextResponse.json(await loadAccounts(user.id), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "We could not load your balances." }, { status: 500 });
  }
}
