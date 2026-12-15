import { destinationRoute, sql } from "@/lib/destination-routes";
import { markAllRead } from "@/lib/notifications";

export const POST = () => destinationRoute(null, (userId) => markAllRead(sql, userId));
