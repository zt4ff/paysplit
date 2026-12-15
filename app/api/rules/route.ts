import { destinationRoute, sql } from "@/lib/destination-routes";
import { createRule, listRules } from "@/lib/rules";

export const GET = () => destinationRoute(null, (userId) => listRules(sql, userId));
export const POST = (request: Request) => destinationRoute(request, async (userId, body) => ({ id: await createRule(sql, userId, body) }));
