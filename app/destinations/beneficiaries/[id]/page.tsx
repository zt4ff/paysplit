import { Suspense } from "react";
import DestinationDetail from "@/app/components/destination-detail";

export default function Page() {
  return <Suspense fallback={<main className="min-h-svh bg-[#fbfdff]" />}><DestinationDetail kind="beneficiary" /></Suspense>;
}
