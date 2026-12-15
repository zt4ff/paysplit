import { destinationRoute, sql } from "@/lib/destination-routes";
import { createWallet } from "@/lib/destinations";

export const POST = (request: Request) => destinationRoute(request, async (userId, body) => ({ id: await createWallet(sql, userId, body) }));
