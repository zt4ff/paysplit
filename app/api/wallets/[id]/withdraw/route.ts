import { destinationRoute, sql } from "@/lib/destination-routes";
import { isId, withdrawFromWallet } from "@/lib/destinations";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return destinationRoute(request, async (userId, body) => (isId(id) ? withdrawFromWallet(sql, userId, id, body) : null));
}
