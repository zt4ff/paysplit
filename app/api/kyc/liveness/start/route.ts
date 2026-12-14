import { NextResponse } from "next/server";
import { consumeRateLimit } from "@/lib/auth";
import { sql } from "@/lib/db";
import { readKycRow, recordKycEvent, signedInUser, unauthenticated } from "@/lib/kyc-server";

export async function POST() {
  try {
    const user = await signedInUser();
    if (!user) return unauthenticated();

    const onboarding = await readKycRow(user.id);
    if (!onboarding || !["completed", "skipped"].includes(onboarding.profile_status) || !["mock_passed", "skipped"].includes(onboarding.identity_status)) {
      return NextResponse.json({ error: "Complete or skip the profile and identity steps first." }, { status: 409 });
    }
    if (onboarding.liveness_status === "passed") {
      return NextResponse.json({ status: "passed", kycStatus: onboarding.kyc_status });
    }

    const rateAllowed = await consumeRateLimit("kyc-liveness", user.id, 8, 900);
    if (!rateAllowed) return NextResponse.json({ error: "Too many verification attempts. Please wait and try again." }, { status: 429 });

    await sql`
      UPDATE kyc_onboarding
      SET liveness_status = 'in_progress', current_step = 'liveness',
          kyc_status = 'in_progress', updated_at = NOW()
      WHERE user_id = ${user.id}
    `;
    await recordKycEvent(user.id, "liveness", "in_progress", "mock_liveness_started");

    return NextResponse.json({ status: "in_progress" });
  } catch {
    return NextResponse.json({ error: "We could not start the liveness check." }, { status: 500 });
  }
}
