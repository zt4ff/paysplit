import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE, sessionUser } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET() {
  try {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    const user = await sessionUser(token);
    return NextResponse.json({
      user: user ? {
        id: user.id,
        firstName: user.first_name,
        lastName: user.last_name,
        email: user.email,
      } : null,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "We could not read your session." }, { status: 500 });
  }
}
