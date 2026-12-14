import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { SESSION_COOKIE, sessionUser } from "@/lib/auth";

export type KycRow = {
  user_id: string;
  country_code: string | null;
  phone_e164: string | null;
  profile_status: "not_started" | "completed" | "skipped";
  identity_status: "not_started" | "mock_passed" | "skipped";
  identity_type: string | null;
  liveness_status: "not_started" | "in_progress" | "passed" | "failed" | "skipped" | "incomplete";
  current_step: "profile" | "identity" | "liveness";
  kyc_status: "incomplete" | "in_progress" | "failed" | "completed";
  updated_at: Date;
};

export async function signedInUser() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return sessionUser(token);
}

export function unauthenticated() {
  return NextResponse.json({ error: "Sign in to continue your onboarding." }, { status: 401 });
}

export async function readKycRow(userId: string) {
  const [row] = await sql<KycRow[]>`
    SELECT user_id, country_code, phone_e164, profile_status, identity_status,
      identity_type, liveness_status, current_step, kyc_status, updated_at
    FROM kyc_onboarding WHERE user_id = ${userId} LIMIT 1
  `;
  return row ?? null;
}

export async function recordKycEvent(userId: string, step: string, status: string, reasonCode: string | null = null) {
  await sql`
    INSERT INTO kyc_events (user_id, step, status, reason_code)
    VALUES (${userId}, ${step}, ${status}, ${reasonCode})
  `;
}

export function overallKycStatus(row: KycRow | null) {
  if (!row) return "incomplete" as const;
  if (row.kyc_status === "failed") return "failed" as const;
  if (row.profile_status === "completed" && row.identity_status === "mock_passed" && row.liveness_status === "passed") {
    return "completed" as const;
  }
  if (row.liveness_status === "in_progress") return "in_progress" as const;
  return "incomplete" as const;
}

