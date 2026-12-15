import { sql } from "@/lib/db";
import { signedInSetupUser } from "@/lib/setup-server";
import { receiptHtml, transactionDetail } from "@/lib/transactions";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await signedInSetupUser();
  if (!user) return new Response("Sign in to see this receipt.", { status: 401 });
  const detail = await transactionDetail(sql, user.id, id);
  if (!detail) return new Response("Receipt not found.", { status: 404 });
  return new Response(receiptHtml(detail, `${user.first_name} ${user.last_name}`.trim()), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
