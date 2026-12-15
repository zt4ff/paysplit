import { destinationRoute, sql } from "@/lib/destination-routes";
import { setEmailNotifications } from "@/lib/notifications";

export const PATCH = (request: Request) => destinationRoute(request, (userId, body) => setEmailNotifications(sql, userId, body));
