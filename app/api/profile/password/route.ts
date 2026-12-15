import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { consumeRateLimit, digest, hashPassword, SESSION_COOKIE, sessionUser, verifyPassword } from "@/lib/auth";
import { sql } from "@/lib/db";
import { replacePassword } from "@/lib/profile";

export async function POST(request: Request) {
  try {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    const user = await sessionUser(token);
    if (!user || !token) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
    const body = await request.json().catch(() => ({}));
    const current = typeof body?.currentPassword === "string" ? body.currentPassword : "";
    const next = typeof body?.newPassword === "string" ? body.newPassword : "";
    if (current.length < 1 || current.length > 128) return NextResponse.json({ error: "Enter your current password." }, { status: 400 });
    if (next.length < 8 || next.length > 128) return NextResponse.json({ error: "Use a new password with at least 8 characters." }, { status: 400 });
    if (next === current) return NextResponse.json({ error: "Choose a password you are not already using." }, { status: 400 });
    if (!(await consumeRateLimit("password-change", user.id, 5, 900))) {
      return NextResponse.json({ error: "Too many attempts. Please wait and try again." }, { status: 429 });
    }
    const [row] = await sql<{ password_hash: string }[]>`SELECT password_hash FROM users WHERE id = ${user.id}`;
    if (!(await verifyPassword(current, row?.password_hash))) return NextResponse.json({ error: "Your current password is incorrect." }, { status: 400 });
    return NextResponse.json(await replacePassword(sql, user.id, await hashPassword(next), digest(token)));
  } catch {
    return NextResponse.json({ error: "We could not change your password right now." }, { status: 500 });
  }
}
