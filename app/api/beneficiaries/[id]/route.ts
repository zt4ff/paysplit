import { destinationRoute, resolveBankAccount, sql } from "@/lib/destination-routes";
import { archiveBeneficiary, beneficiaryDetail, isId, updateBeneficiary } from "@/lib/destinations";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  return destinationRoute(null, async (userId) => (isId(id) ? beneficiaryDetail(sql, userId, id) : null));
}

export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  return destinationRoute(request, async (userId, body) => (isId(id) ? updateBeneficiary(sql, resolveBankAccount, userId, id, body) : null));
}

export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  return destinationRoute(request, async (userId) => (isId(id) ? archiveBeneficiary(sql, userId, id) : null));
}
