import { destinationRoute, sql } from "@/lib/destination-routes";
import { listTransactions } from "@/lib/transactions";

export const GET = (request: Request) =>
  destinationRoute(null, (userId) => listTransactions(sql, userId, Object.fromEntries(new URL(request.url).searchParams)));
