import { NextResponse } from "next/server";
import { consumeRateLimit } from "@/lib/auth";
import { loadCollectionAccount, openCollectionAccount } from "@/lib/collection";
import { HepaidError } from "@/lib/hepaid";
import { setupUnauthorized, signedInSetupUser } from "@/lib/setup-server";

const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET() {
  try {
    const user = await signedInSetupUser();
    if (!user) return setupUnauthorized();
    return NextResponse.json({ account: await loadCollectionAccount(user.id) }, noStore);
  } catch {
    return NextResponse.json({ error: "We could not load your salary account." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await signedInSetupUser();
    if (!user) return setupUnauthorized();
    const body = await request.json().catch(() => ({}));
    const idType = body.idType === "nin" ? "Nin" : body.idType === "bvn" ? "Bvn" : null;
    const idNumber = typeof body.idNumber === "string" ? body.idNumber.replace(/[\s-]/g, "") : "";
    if (!idType) return NextResponse.json({ error: "Choose BVN or NIN." }, { status: 400 });
    if (!/^\d{11}$/.test(idNumber)) return NextResponse.json({ error: `${idType.toUpperCase()} must contain 11 digits.` }, { status: 400 });
    if (!(await consumeRateLimit("collection-account", user.id, 5, 900))) {
      return NextResponse.json({ error: "Too many attempts. Please wait and try again." }, { status: 429 });
    }
    return NextResponse.json({ account: await openCollectionAccount(user, { type: idType, number: idNumber }) }, noStore);
  } catch (error) {
    if (error instanceof HepaidError && ["gateway_refused", "identity_required", "validation_failed"].includes(error.code)) {
      return NextResponse.json({ error: "The bank could not verify that number. Check it and try again." }, { status: 422 });
    }
    return NextResponse.json({ error: "We could not open your salary account. Please try again." }, { status: 502 });
  }
}
