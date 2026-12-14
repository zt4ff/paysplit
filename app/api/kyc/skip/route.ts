import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { recordKycEvent, signedInUser, unauthenticated } from "@/lib/kyc-server";

const allowedSteps = new Set(["profile", "identity", "liveness"]);

export async function POST(request: Request) {
  try {
    const user = await signedInUser();
    if (!user) return unauthenticated();
    const body = await request.json();
    const step = typeof body.step === "string" ? body.step : "";
    if (!allowedSteps.has(step)) return NextResponse.json({ error: "That onboarding step is not valid." }, { status: 400 });

    if (step === "profile") {
      await sql`
        INSERT INTO kyc_onboarding (user_id, profile_status, current_step, kyc_status)
        VALUES (${user.id}, 'skipped', 'identity', 'incomplete')
        ON CONFLICT (user_id) DO UPDATE SET
          profile_status = CASE WHEN kyc_onboarding.profile_status = 'completed' THEN 'completed' ELSE 'skipped' END,
          current_step = CASE WHEN kyc_onboarding.profile_status = 'completed' THEN kyc_onboarding.current_step ELSE 'identity' END,
          updated_at = NOW()
      `;
    } else if (step === "identity") {
      await sql`
        INSERT INTO kyc_onboarding (user_id, identity_status, current_step, kyc_status)
        VALUES (${user.id}, 'skipped', 'liveness', 'incomplete')
        ON CONFLICT (user_id) DO UPDATE SET
          identity_status = CASE WHEN kyc_onboarding.identity_status = 'mock_passed' THEN 'mock_passed' ELSE 'skipped' END,
          current_step = 'liveness',
          updated_at = NOW()
      `;
    } else {
      await sql`
        INSERT INTO kyc_onboarding (user_id, liveness_status, current_step, kyc_status)
        VALUES (${user.id}, 'skipped', 'liveness', 'incomplete')
        ON CONFLICT (user_id) DO UPDATE SET
          liveness_status = CASE WHEN kyc_onboarding.liveness_status IN ('passed', 'failed') THEN kyc_onboarding.liveness_status ELSE 'skipped' END,
          kyc_status = CASE
            WHEN kyc_onboarding.profile_status = 'completed'
              AND kyc_onboarding.identity_status = 'mock_passed'
              AND kyc_onboarding.liveness_status = 'passed' THEN 'completed'
            WHEN kyc_onboarding.liveness_status = 'failed' THEN 'failed'
            ELSE 'incomplete'
          END,
          updated_at = NOW()
      `;
    }

    await recordKycEvent(user.id, step, "skipped", "user_skipped_step");
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "We could not update your onboarding progress." }, { status: 500 });
  }
}
