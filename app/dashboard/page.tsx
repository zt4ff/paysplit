import { Suspense } from "react";
import Dashboard from "@/app/components/dashboard";

export default function DashboardPage() {
  return <Suspense fallback={<main className="min-h-svh bg-[#fbfdff]" />}><Dashboard /></Suspense>;
}
