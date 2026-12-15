import { NextResponse } from "next/server";
import { consumeRateLimit } from "@/lib/auth";
import { syncAndSplit } from "@/lib/collection";
import { setupUnauthorized, signedInSetupUser } from "@/lib/setup-server";

// Catches up on pay-ins, splits and transfers when a webhook was missed or is not configured.
export async function POST() {
  try {
    const user = await signedInSetupUser();
    if (!user) return setupUnauthorized();
    if (!(await consumeRateLimit("pay-in-sync", user.id, 20, 300))) return NextResponse.json({ recorded: 0, throttled: true });
    return NextResponse.json({ recorded: (await syncAndSplit(user.id, "pay_in")).recorded });
  } catch {
    return NextResponse.json({ error: "We could not check for new pay-ins." }, { status: 502 });
  }
}
