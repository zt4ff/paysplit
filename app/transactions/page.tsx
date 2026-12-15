import { Suspense } from "react";
import Transactions from "@/app/components/transactions";

export default function TransactionsPage() {
  return <Suspense fallback={<main className="min-h-svh bg-[#fbfdff]" />}><Transactions /></Suspense>;
}
