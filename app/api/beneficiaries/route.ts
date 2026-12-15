import { destinationRoute, resolveBankAccount, sql } from "@/lib/destination-routes";
import { createBeneficiary } from "@/lib/destinations";

export const POST = (request: Request) => destinationRoute(request, async (userId, body) => ({ id: await createBeneficiary(sql, resolveBankAccount, userId, body) }));
