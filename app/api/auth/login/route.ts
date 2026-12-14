import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { consumeRateLimit, issueSession, normalizeEmail, requestIp, setSessionCookie, verifyPassword } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 1 || password.length > 128) {
      return NextResponse.json({ error: "Enter a valid email and password." }, { status: 400 });
    }
    const [ipAllowed, emailAllowed] = await Promise.all([
      consumeRateLimit("login-ip", requestIp(request), 12, 900),
      consumeRateLimit("login-email", email, 8, 900),
    ]);
    if (!ipAllowed || !emailAllowed) return NextResponse.json({ error: "Too many sign-in attempts. Please wait and try again." }, { status: 429 });

    const [user] = await sql<{ id: string; first_name: string; last_name: string; email: string; password_hash: string; email_verified_at: Date | null }[]>`
      SELECT id, first_name, last_name, email, password_hash, email_verified_at
      FROM users WHERE LOWER(email) = ${email} LIMIT 1
    `;
    const valid = await verifyPassword(password, user?.password_hash);
    if (!valid || !user) return NextResponse.json({ error: "Email or password is incorrect." }, { status: 401 });
    if (!user.email_verified_at) return NextResponse.json({ error: "Verify your email to sign in.", needsVerification: true, email }, { status: 403 });

    const session = await issueSession(user.id);
    await setSessionCookie(session.token, session.expiresAt);
    return NextResponse.json({ ok: true, user: { id: user.id, firstName: user.first_name, lastName: user.last_name, email: user.email } });
  } catch {
    return NextResponse.json({ error: "We could not sign you in right now." }, { status: 500 });
  }
}
