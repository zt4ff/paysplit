import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { clearSessionCookie, digest, SESSION_COOKIE } from "@/lib/auth";
import { sql } from "@/lib/db";

export const runtime = "nodejs";

export async function POST() {
  try {
    const jar = await cookies();
    const token = jar.get(SESSION_COOKIE)?.value;
    if (token) await sql`DELETE FROM auth_sessions WHERE token_hash = ${digest(token)}`;
    await clearSessionCookie();
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "We could not sign you out right now." }, { status: 500 });
  }
}
