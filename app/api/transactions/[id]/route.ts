import { destinationRoute, sql } from "@/lib/destination-routes";
import { transactionDetail } from "@/lib/transactions";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return destinationRoute(null, (userId) => transactionDetail(sql, userId, id));
}
