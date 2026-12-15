import { destinationRoute, sql } from "@/lib/destination-routes";
import { archiveWallet, isId, updateWallet, walletDetail } from "@/lib/destinations";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  return destinationRoute(null, async (userId) => (isId(id) ? walletDetail(sql, userId, id) : null));
}

export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  return destinationRoute(request, async (userId, body) => (isId(id) ? updateWallet(sql, userId, id, body) : null));
}

export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  return destinationRoute(request, async (userId) => (isId(id) ? archiveWallet(sql, userId, id) : null));
}
