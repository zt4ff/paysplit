import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { recordKycEvent, signedInUser, unauthenticated } from "@/lib/kyc-server";

export async function POST() {
  try {
    const user = await signedInUser();
    if (!user) return unauthenticated();

    const [updated] = await sql<{ user_id: string }[]>`
      UPDATE kyc_onboarding
      SET liveness_status = 'incomplete', kyc_status = 'incomplete', updated_at = NOW()
      WHERE user_id = ${user.id} AND liveness_status = 'in_progress'
      RETURNING user_id
    `;
    if (updated) await recordKycEvent(user.id, "liveness", "incomplete", "mock_liveness_abandoned");
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "We could not save the incomplete liveness state." }, { status: 500 });
  }
}
