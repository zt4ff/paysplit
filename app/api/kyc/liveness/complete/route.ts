import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { readKycRow, recordKycEvent, signedInUser, unauthenticated } from "@/lib/kyc-server";

export async function POST() {
  try {
    const user = await signedInUser();
    if (!user) return unauthenticated();

    const onboarding = await readKycRow(user.id);
    if (!onboarding) return NextResponse.json({ error: "Start KYC before completing liveness." }, { status: 409 });
    if (onboarding.liveness_status === "passed") {
      return NextResponse.json({ status: "passed", kycStatus: onboarding.kyc_status });
    }
    if (onboarding.liveness_status !== "in_progress") {
      return NextResponse.json({ error: "Start the liveness check before submitting its result." }, { status: 409 });
    }

    // Mock provider behavior: accepted checks always pass; raw frames or biometrics are never collected.
    const kycStatus = onboarding.profile_status === "completed" && onboarding.identity_status === "mock_passed"
      ? "completed"
      : "incomplete";
    const [updated] = await sql<{ user_id: string }[]>`
      UPDATE kyc_onboarding
      SET liveness_status = 'passed', kyc_status = ${kycStatus},
          current_step = 'liveness', updated_at = NOW()
      WHERE user_id = ${user.id} AND liveness_status = 'in_progress'
      RETURNING user_id
    `;
    if (!updated) {
      const current = await readKycRow(user.id);
      return NextResponse.json({ status: current?.liveness_status ?? "incomplete", kycStatus: current?.kyc_status ?? "incomplete" });
    }
    await recordKycEvent(user.id, "liveness", "passed", "mock_liveness_passed");

    return NextResponse.json({ status: "passed", kycStatus });
  } catch {
    return NextResponse.json({ error: "We could not complete the liveness check." }, { status: 500 });
  }
}
