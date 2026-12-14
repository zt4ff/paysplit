import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { isMockIdType, isValidMockId } from "@/lib/kyc-config";
import { readKycRow, recordKycEvent, signedInUser, unauthenticated } from "@/lib/kyc-server";

export async function POST(request: Request) {
  try {
    const user = await signedInUser();
    if (!user) return unauthenticated();
    const body = await request.json();
    const idType = typeof body.idType === "string" ? body.idType.toLowerCase() : "";
    const idNumber = typeof body.idNumber === "string" ? body.idNumber.trim() : "";
    if (!isMockIdType(idType)) return NextResponse.json({ error: "Choose a supported identity document." }, { status: 400 });
    if ((idType === "bvn" || idType === "nin") && !isValidMockId(idNumber, idType)) {
      return NextResponse.json({ error: `${idType.toUpperCase()} must contain 11 digits.` }, { status: 400 });
    }
    if ((idType === "passport" || idType === "drivers_license") && !isValidMockId(idNumber, idType)) {
      return NextResponse.json({ error: "Enter a valid document number." }, { status: 400 });
    }

    const existing = await readKycRow(user.id);
    const idTypeChanged = Boolean(existing?.identity_type && existing.identity_type !== idType);
    const nextKycStatus = !idTypeChanged && existing?.profile_status === "completed" && existing.liveness_status === "passed"
      ? "completed"
      : idTypeChanged ? "incomplete" : existing?.kyc_status ?? "incomplete";
    await sql`
      INSERT INTO kyc_onboarding (user_id, identity_status, identity_type, liveness_status, current_step, kyc_status, updated_at)
      VALUES (
        ${user.id}, 'mock_passed', ${idType},
        ${idTypeChanged ? "not_started" : existing?.liveness_status ?? "not_started"},
        'liveness',
        ${nextKycStatus}, NOW()
      )
      ON CONFLICT (user_id) DO UPDATE SET
        identity_status = 'mock_passed',
        identity_type = EXCLUDED.identity_type,
        liveness_status = EXCLUDED.liveness_status,
        current_step = 'liveness',
        kyc_status = EXCLUDED.kyc_status,
        updated_at = NOW()
    `;
    await recordKycEvent(user.id, "identity", "mock_passed", "mock_identity_passed");
    return NextResponse.json({ onboarding: await readKycRow(user.id), demo: true });
  } catch {
    return NextResponse.json({ error: "We could not complete the demo identity check." }, { status: 500 });
  }
}
