import { destinationRoute, sql } from "@/lib/destination-routes";
import { reorderRules } from "@/lib/rules";

export const POST = (request: Request) => destinationRoute(request, (userId, body) => reorderRules(sql, userId, body.order));
