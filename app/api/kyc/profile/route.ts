import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { isKycCountry } from "@/lib/kyc-config";
import { readKycRow, recordKycEvent, signedInUser, unauthenticated } from "@/lib/kyc-server";

export async function POST(request: Request) {
  try {
    const user = await signedInUser();
    if (!user) return unauthenticated();
    const body = await request.json();
    const countryCode = typeof body.countryCode === "string" ? body.countryCode.toUpperCase() : "";
    const phoneE164 = typeof body.phoneE164 === "string" ? body.phoneE164.trim() : "";
    if (!isKycCountry(countryCode)) return NextResponse.json({ error: "Choose a supported country." }, { status: 400 });
    if (!/^\+[1-9]\d{7,14}$/.test(phoneE164)) return NextResponse.json({ error: "Enter a valid mobile number with its country code." }, { status: 400 });

    const previous = await readKycRow(user.id);
    const changed = Boolean(previous && (previous.country_code !== countryCode || previous.phone_e164 !== phoneE164));
    await sql`
      INSERT INTO kyc_onboarding (user_id, country_code, phone_e164, profile_status, identity_status, identity_type, liveness_status, current_step, kyc_status, updated_at)
      VALUES (
        ${user.id}, ${countryCode}, ${phoneE164}, 'completed',
        ${changed ? "not_started" : previous?.identity_status ?? "not_started"},
        ${changed ? null : previous?.identity_type ?? null},
        ${changed ? "not_started" : previous?.liveness_status ?? "not_started"},
        ${changed || !previous ? "identity" : previous.current_step},
        ${changed ? "incomplete" : previous?.kyc_status ?? "incomplete"}, NOW()
      )
      ON CONFLICT (user_id) DO UPDATE SET
        country_code = EXCLUDED.country_code,
        phone_e164 = EXCLUDED.phone_e164,
        profile_status = 'completed',
        identity_status = EXCLUDED.identity_status,
        identity_type = EXCLUDED.identity_type,
        liveness_status = EXCLUDED.liveness_status,
        current_step = EXCLUDED.current_step,
        kyc_status = EXCLUDED.kyc_status,
        updated_at = NOW()
    `;
    await recordKycEvent(user.id, "profile", "completed", "profile_saved");
    return NextResponse.json({ onboarding: await readKycRow(user.id) });
  } catch {
    return NextResponse.json({ error: "We could not save your profile details." }, { status: 500 });
  }
}
