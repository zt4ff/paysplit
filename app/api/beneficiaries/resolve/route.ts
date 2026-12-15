import { consumeRateLimit } from "@/lib/auth";
import { destinationRoute, resolveBankAccount } from "@/lib/destination-routes";
import { DestinationError, resolveBeneficiaryName } from "@/lib/destinations";

// Name enquiry for the add-beneficiary form. Limited because each lookup can cost money.
export const POST = (request: Request) => destinationRoute(request, async (userId, body) => {
  if (!(await consumeRateLimit("name-enquiry", userId, 30, 300))) throw new DestinationError("Too many lookups. Please wait and try again.", 429);
  return { accountName: await resolveBeneficiaryName(resolveBankAccount, body.bankName, body.accountNumber) };
});
