import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { consumeRateLimit, issueSession, matchesVerification, normalizeEmail, requestIp, setSessionCookie } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
    const code = typeof body.code === "string" ? body.code.replace(/\s/g, "") : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) {
      return NextResponse.json({ error: "Enter the 6-digit code we emailed you." }, { status: 400 });
    }
    const [ipAllowed, emailAllowed] = await Promise.all([
      consumeRateLimit("verify-ip", requestIp(request), 12, 900),
      consumeRateLimit("verify-email", email, 8, 900),
    ]);
    if (!ipAllowed || !emailAllowed) return NextResponse.json({ error: "Too many attempts. Request a new code later." }, { status: 429 });

    const result = await sql.begin(async (tx) => {
      const [record] = await tx<{ id: string; first_name: string; last_name: string; email: string; code_hash: string; attempts: number; expires_at: Date }[]>`
        SELECT u.id, u.first_name, u.last_name, u.email, v.code_hash, v.attempts, v.expires_at
        FROM users u JOIN email_verifications v ON v.user_id = u.id
        WHERE LOWER(u.email) = ${email} AND u.email_verified_at IS NULL
        FOR UPDATE OF u, v
      `;
      if (!record || new Date(record.expires_at).getTime() < Date.now() || record.attempts >= 5) {
        return { ok: false as const };
      }
      if (!matchesVerification(record.id, code, record.code_hash)) {
        await tx`UPDATE email_verifications SET attempts = attempts + 1 WHERE user_id = ${record.id}`;
        return { ok: false as const };
      }
      await tx`UPDATE users SET email_verified_at = NOW(), updated_at = NOW() WHERE id = ${record.id}`;
      await tx`DELETE FROM email_verifications WHERE user_id = ${record.id}`;
      return { ok: true as const, user: { id: record.id, firstName: record.first_name, lastName: record.last_name, email: record.email } };
    });

    if (!result.ok) return NextResponse.json({ error: "That code is invalid or expired. Request a new one and try again." }, { status: 400 });
    const session = await issueSession(result.user.id);
    await setSessionCookie(session.token, session.expiresAt);
    return NextResponse.json({ ok: true, user: result.user });
  } catch {
    return NextResponse.json({ error: "We could not verify your email right now." }, { status: 500 });
  }
}
