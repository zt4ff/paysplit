import { NextResponse } from "next/server";
import { consumeRateLimit } from "@/lib/auth";
import { syncAndSplit } from "@/lib/collection";
import { setupUnauthorized, signedInSetupUser } from "@/lib/setup-server";

const messages: Record<string, string> = {
  kyc_incomplete: "Complete identity verification before money can be split.",
  no_rules: "Add an active split rule first.",
  nothing_to_split: "There is no money in your salary account to split.",
};

// Manual trigger. It can only split pay-ins that have not been split yet, so pressing it twice never pays twice.
export async function POST() {
  try {
    const user = await signedInSetupUser();
    if (!user) return setupUnauthorized();
    if (!(await consumeRateLimit("manual-split", user.id, 10, 300))) {
      return NextResponse.json({ error: "Too many attempts. Please wait and try again." }, { status: 429 });
    }
    const { outcomes } = await syncAndSplit(user.id, "manual");
    const started = outcomes.filter((outcome) => outcome.status === "created").length;
    if (started) return NextResponse.json({ started });
    const blocked = outcomes.find((outcome) => messages[outcome.status]);
    return NextResponse.json({ started: 0, error: blocked ? messages[blocked.status] : "Every pay-in has already been split." }, { status: 409 });
  } catch {
    return NextResponse.json({ error: "We could not run the split. Please try again." }, { status: 502 });
  }
}
