import { NextResponse } from "next/server";
import { refreshTransfer, syncAndSplitForWallet } from "@/lib/collection";
import { sql } from "@/lib/db";
import { verifyWebhookSignature } from "@/lib/hepaid";

export async function POST(request: Request) {
  const secret = process.env.HEPAID_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhooks are not configured." }, { status: 503 });
  // The signature covers the exact bytes received, so read the body as text.
  const rawBody = await request.text();
  if (!verifyWebhookSignature(rawBody, request.headers.get("hepaid-signature"), secret)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }
  let event: { id?: unknown; type?: unknown; data?: { reference?: unknown; wallet?: { reference?: unknown } } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  }
  if (typeof event.id !== "string" || typeof event.type !== "string") return NextResponse.json({ error: "Invalid body." }, { status: 400 });

  try {
    const reference = event.data?.wallet?.reference;
    // The event is only a prompt: amounts come from HePaid's statement, and a repeat records nothing new.
    if (event.type === "wallet.credited" && typeof reference === "string") await syncAndSplitForWallet(reference);
    if (event.type.startsWith("transfer.") && typeof event.data?.reference === "string") await refreshTransfer(event.data.reference);
    await sql`INSERT INTO webhook_events (provider, event_id, event_type) VALUES ('hepaid', ${event.id}, ${event.type}) ON CONFLICT DO NOTHING`;
    return NextResponse.json({ ok: true });
  } catch {
    // A non-2xx makes HePaid retry.
    return NextResponse.json({ error: "Could not process the event." }, { status: 500 });
  }
}
