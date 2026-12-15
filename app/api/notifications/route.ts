import { destinationRoute, sql } from "@/lib/destination-routes";
import { listNotifications } from "@/lib/notifications";

export const GET = () => destinationRoute(null, (userId) => listNotifications(sql, userId));
