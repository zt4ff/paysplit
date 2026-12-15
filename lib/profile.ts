import type { Sql } from "postgres";
import { DestinationError } from "./destinations.ts";

type Row = {
  first_name: string; last_name: string; email: string; created_at: Date; country_code: string | null; phone_e164: string | null;
  profile_status: string | null; identity_status: string | null; liveness_status: string | null; kyc_status: string | null; sessions: number; email_notifications: boolean;
};

export async function loadProfile(sql: Sql, userId: string) {
  const [row] = await sql<Row[]>`
    SELECT u.first_name, u.last_name, u.email, u.created_at, u.email_notifications, k.country_code, k.phone_e164, k.profile_status, k.identity_status, k.liveness_status, k.kyc_status,
      (SELECT COUNT(*)::int FROM auth_sessions s WHERE s.user_id = u.id AND s.expires_at > NOW()) AS sessions
    FROM users u LEFT JOIN kyc_onboarding k ON k.user_id = u.id
    WHERE u.id = ${userId}
  `;
  if (!row) return null;
  const verified = row.kyc_status !== "failed" && row.profile_status === "completed" && row.identity_status === "mock_passed" && row.liveness_status === "passed";
  return {
    firstName: row.first_name, lastName: row.last_name, email: row.email, memberSince: row.created_at,
    countryCode: row.country_code, phone: row.phone_e164,
    kycStatus: verified ? "completed" as const : row.kyc_status === "failed" ? "failed" as const : "incomplete" as const,
    activeSessions: row.sessions, emailNotifications: row.email_notifications,
  };
}

function name(value: unknown, label: string) {
  const text = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (text.length < 1 || text.length > 80) throw new DestinationError(`Enter your ${label} name.`);
  return text;
}

export async function updateName(sql: Sql, userId: string, body: Record<string, unknown>) {
  const firstName = name(body.firstName, "first");
  const lastName = name(body.lastName, "last");
  await sql`UPDATE users SET first_name = ${firstName}, last_name = ${lastName}, updated_at = NOW() WHERE id = ${userId}`;
  return { firstName, lastName };
}

/** Stores the new password and signs out every other device, so a stolen session dies with the old password. */
export async function replacePassword(sql: Sql, userId: string, passwordHash: string, keepTokenHash: string) {
  return sql.begin(async (transaction) => {
    await transaction`UPDATE users SET password_hash = ${passwordHash}, updated_at = NOW() WHERE id = ${userId}`;
    const ended = await transaction`DELETE FROM auth_sessions WHERE user_id = ${userId} AND token_hash <> ${keepTokenHash}`;
    return { signedOutSessions: ended.count };
  });
}
