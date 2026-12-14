import { NextResponse } from "next/server";
import { overallKycStatus, readKycRow, signedInUser, unauthenticated } from "@/lib/kyc-server";

export async function GET() {
  try {
    const user = await signedInUser();
    if (!user) return unauthenticated();
    const onboarding = await readKycRow(user.id);

    return NextResponse.json({
      user: { firstName: user.first_name, lastName: user.last_name },
      onboarding: onboarding ? {
        countryCode: onboarding.country_code,
        phoneE164: onboarding.phone_e164,
        profileStatus: onboarding.profile_status,
        identityStatus: onboarding.identity_status,
        identityType: onboarding.identity_type,
        livenessStatus: onboarding.liveness_status,
        currentStep: onboarding.current_step,
        status: overallKycStatus(onboarding),
        updatedAt: onboarding.updated_at,
      } : null,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "We could not load your KYC progress." }, { status: 500 });
  }
}
