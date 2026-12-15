import { destinationRoute, sql } from "@/lib/destination-routes";
import { loadProfile, updateName } from "@/lib/profile";

export const GET = () => destinationRoute(null, (userId) => loadProfile(sql, userId));
export const PATCH = (request: Request) => destinationRoute(request, (userId, body) => updateName(sql, userId, body));
