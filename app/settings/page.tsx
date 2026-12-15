import { Suspense } from "react";
import Settings from "@/app/components/settings";

export default function SettingsPage() {
  return <Suspense fallback={<main className="min-h-svh bg-[#fbfdff]" />}><Settings /></Suspense>;
}
