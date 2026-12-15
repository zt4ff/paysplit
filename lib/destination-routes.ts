import "server-only";
import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { DestinationError } from "@/lib/destinations";
import { resolveBankAccount } from "@/lib/hepaid";
import { setupUnauthorized, signedInSetupUser } from "@/lib/setup-server";

export { sql, resolveBankAccount };

type Handler = (userId: string, body: Record<string, unknown>) => Promise<unknown>;

/** Signs the user in, reads a JSON object body when there is one, and turns a DestinationError into its message. */
export async function destinationRoute(request: Request | null, handler: Handler) {
  try {
    const user = await signedInSetupUser();
    if (!user) return setupUnauthorized();
    let body: Record<string, unknown> = {};
    if (request && request.method !== "GET" && request.method !== "DELETE") {
      const parsed = await request.json().catch(() => null);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return NextResponse.json({ error: "That request is not valid." }, { status: 400 });
      body = parsed;
    }
    const result = await handler(user.id, body);
    if (result === null) return NextResponse.json({ error: "Not found." }, { status: 404 });
    return NextResponse.json(result ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof DestinationError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
