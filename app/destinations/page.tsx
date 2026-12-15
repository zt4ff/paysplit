import { Suspense } from "react";
import Destinations from "@/app/components/destinations";

export default function DestinationsPage() {
  return <Suspense fallback={<main className="min-h-svh bg-[#fbfdff]" />}><Destinations /></Suspense>;
}
