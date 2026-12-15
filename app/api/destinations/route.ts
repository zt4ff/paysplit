import { destinationRoute, sql } from "@/lib/destination-routes";
import { listDestinations } from "@/lib/destinations";

export const GET = () => destinationRoute(null, (userId) => listDestinations(sql, userId));
