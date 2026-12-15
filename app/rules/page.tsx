import { Suspense } from "react";
import SplitRules from "@/app/components/split-rules";

export default function RulesPage() {
  return <Suspense fallback={<main className="min-h-svh bg-[#fbfdff]" />}><SplitRules /></Suspense>;
}
