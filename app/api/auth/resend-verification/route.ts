import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { consumeRateLimit, newVerificationCode, normalizeEmail, requestIp, storeVerification } from "@/lib/auth";
import { sendVerificationEmail } from "@/lib/email";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    const [ipAllowed, emailAllowed] = await Promise.all([
      consumeRateLimit("resend-ip", requestIp(request), 8, 900),
      consumeRateLimit("resend-email", email, 4, 900),
    ]);
    if (!ipAllowed || !emailAllowed) return NextResponse.json({ error: "Please wait before requesting another code." }, { status: 429 });

    const [user] = await sql<{ id: string; first_name: string; email: string; resend_after: Date | null }[]>`
      SELECT u.id, u.first_name, u.email, v.resend_after
      FROM users u LEFT JOIN email_verifications v ON v.user_id = u.id
      WHERE LOWER(u.email) = ${email} AND u.email_verified_at IS NULL
      LIMIT 1
    `;
    if (!user || (user.resend_after && new Date(user.resend_after).getTime() > Date.now())) {
      return NextResponse.json({ ok: true, message: "If the account needs verification, a new code will be sent shortly." }, { status: 202 });
    }

    const code = newVerificationCode();
    await storeVerification(user.id, code);
    try {
      await sendVerificationEmail(email, code, user.first_name);
    } catch {
      console.error("PaySplit verification email delivery failed");
      return NextResponse.json({ error: "We could not send the email. Please try again shortly." }, { status: 503 });
    }
    return NextResponse.json({ ok: true, message: "A new verification code has been sent." });
  } catch {
    return NextResponse.json({ error: "We could not send a new code right now." }, { status: 500 });
  }
}
