import { sql } from "@/lib/db";
import { DestinationError } from "@/lib/destinations";
import { signedInSetupUser } from "@/lib/setup-server";
import { salaryStatement, statementCsv } from "@/lib/transactions";

export async function GET(request: Request) {
  const user = await signedInSetupUser();
  if (!user) return new Response("Sign in to download your statement.", { status: 401 });
  try {
    const statement = await salaryStatement(sql, user.id, Object.fromEntries(new URL(request.url).searchParams));
    const name = `paysplit-statement${statement.from ? `-${statement.from}` : ""}${statement.to ? `-to-${statement.to}` : ""}.csv`;
    return new Response(statementCsv(statement), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof DestinationError) return new Response(error.message, { status: error.status });
    return new Response("We could not build your statement.", { status: 500 });
  }
}
