import { NextResponse } from "next/server";
import { consumeRateLimit } from "@/lib/auth";
import { syncPayIns } from "@/lib/collection";
import { setupUnauthorized, signedInSetupUser } from "@/lib/setup-server";

// Catches up on pay-ins when a webhook was missed or is not configured.
export async function POST() {
  try {
    const user = await signedInSetupUser();
    if (!user) return setupUnauthorized();
    if (!(await consumeRateLimit("pay-in-sync", user.id, 20, 300))) return NextResponse.json({ recorded: 0, throttled: true });
    return NextResponse.json({ recorded: await syncPayIns(user.id) });
  } catch {
    return NextResponse.json({ error: "We could not check for new pay-ins." }, { status: 502 });
  }
}
