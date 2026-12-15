import { cashFlow } from "@/lib/analytics";
import { destinationRoute, sql } from "@/lib/destination-routes";

export const GET = () => destinationRoute(null, (userId) => cashFlow(sql, userId));
