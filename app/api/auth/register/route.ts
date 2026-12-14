import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { consumeRateLimit, hashPassword, newUserId, newVerificationCode, normalizeEmail, requestIp, storeVerification } from "@/lib/auth";
import { sendVerificationEmail } from "@/lib/email";

function postgresErrorCode(error: unknown) {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") {
    return error.code;
  }
  return undefined;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const firstName = typeof body.firstName === "string" ? body.firstName.trim() : "";
    const lastName = typeof body.lastName === "string" ? body.lastName.trim() : "";
    const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (firstName.length < 1 || firstName.length > 80 || lastName.length < 1 || lastName.length > 80) {
      return NextResponse.json({ error: "Enter your first and last name." }, { status: 400 });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }
    if (password.length < 8 || password.length > 128) {
      return NextResponse.json({ error: "Use a password with at least 8 characters." }, { status: 400 });
    }

    const [ipAllowed, emailAllowed] = await Promise.all([
      consumeRateLimit("register-ip", requestIp(request), 8, 900),
      consumeRateLimit("register-email", email, 4, 3600),
    ]);
    if (!ipAllowed || !emailAllowed) {
      return NextResponse.json({ error: "Too many attempts. Please wait and try again." }, { status: 429 });
    }

    const passwordHash = await hashPassword(password);
    const candidateId = newUserId();
    const code = newVerificationCode();
    const result = await sql.begin(async (tx) => {
      const [existing] = await tx<{ id: string; first_name: string; email_verified_at: Date | null }[]>`
        SELECT id, first_name, email_verified_at FROM users WHERE LOWER(email) = ${email} FOR UPDATE
      `;
      if (existing?.email_verified_at) return { shouldSend: false, userId: existing.id, firstName: existing.first_name };

      const userId = existing?.id ?? candidateId;
      const givenName = firstName;
      if (!existing) {
        await tx`
          INSERT INTO users (id, first_name, last_name, email, password_hash)
          VALUES (${userId}, ${firstName}, ${lastName}, ${email}, ${passwordHash})
        `;
      } else {
        await tx`
          UPDATE users
          SET first_name = ${firstName}, last_name = ${lastName}, password_hash = ${passwordHash}, updated_at = NOW()
          WHERE id = ${userId}
        `;
      }
      return { shouldSend: true, userId, firstName: givenName };
    });

    if (result.shouldSend) {
      await storeVerification(result.userId, code);
      try {
        await sendVerificationEmail(email, code, result.firstName);
      } catch {
        console.error("PaySplit verification email delivery failed");
        return NextResponse.json({ error: "We could not send the verification email. Please try again." }, { status: 503 });
      }
    }

    return NextResponse.json({ ok: true, email, message: "If this email can be registered, a verification code has been sent." }, { status: 202 });
  } catch (error) {
    const code = postgresErrorCode(error);
    const message = error instanceof Error ? error.message : "";
    console.error("PaySplit registration failed", {
      name: error instanceof Error ? error.name : "UnknownError",
      code,
    });

    if (code === "42P01") {
      return NextResponse.json({ error: "The authentication database is not initialized. Run pnpm db:migrate:auth." }, { status: 503 });
    }
    if (message.includes("AUTH_SECRET")) {
      return NextResponse.json({ error: "Authentication server configuration is incomplete." }, { status: 503 });
    }
    return NextResponse.json({ error: "We could not create your account right now." }, { status: 500 });
  }
}
