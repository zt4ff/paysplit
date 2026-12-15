"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Inter } from "next/font/google";
import Link from "next/link";
import AppHeader from "@/app/components/app-header";

export const inter = Inter({ subsets: ["latin"] });

export type RuleSummary = { id: string; name: string; method: "fixed_amount" | "percentage"; amountKobo: string | null; percentBps: number | null; active: boolean; updatedAt: string };
export type WalletSummary = { id: string; name: string; category: string; accentColor: string; targetKobo: string | null; balanceKobo: string; createdAt: string; rule: RuleSummary | null };
export type BeneficiarySummary = { id: string; bankName: string; accountName: string; maskedAccountNumber: string; category: string; narration: string; payable: boolean; rule: RuleSummary | null };

export const ACCENTS: Record<string, string> = { Green: "#11b01e", Blue: "#33a7f5", Purple: "#8a38f5", Orange: "#fc4f24" };

export function formatKobo(kobo: string | null | undefined) {
  const naira = Number(kobo ?? 0) / 100;
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: Number.isInteger(naira) ? 0 : 2, maximumFractionDigits: 2 }).format(naira);
}

export function ruleValue(rule: RuleSummary | null) {
  if (!rule) return "No rule";
  return rule.method === "percentage" ? `${(rule.percentBps ?? 0) / 100}%` : formatKobo(rule.amountKobo);
}

export const formatDate = (value: string) => new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(url, { method, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    window.location.replace("/");
    throw new Error("Sign in to continue.");
  }
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data as T;
}

/** Page frame shared by the destination screens: header, title and breadcrumb. */
export function DestinationPage({ crumbs, action, children, title = "Destinations", active = "Destination" }: { crumbs: { label: string; href?: string }[]; action?: ReactNode; children: ReactNode; title?: string; active?: "Destination" | "Split Rules" | "Transactions" | null }) {
  const [firstName, setFirstName] = useState("");
  useEffect(() => {
    api<{ user: { firstName: string } }>("/api/setup").then((data) => setFirstName(data.user?.firstName ?? "")).catch(() => undefined);
  }, []);
  return (
    <main className={`${inter.className} flex min-h-svh flex-col bg-[#fbfdff] text-[#171918]`}>
      <AppHeader active={active} firstName={firstName} />
      <div className="flex w-full flex-wrap items-end justify-between gap-4 px-4 pb-5 pt-6 sm:px-9">
        <div className="flex flex-col gap-3">
          <h1 className="text-2xl font-normal leading-none">{title}</h1>
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-sm">
            {crumbs.map((crumb, index) => (
              <span key={crumb.label} className="flex items-center gap-2">
                {index > 0 && <span className="text-[#9a9a9a]">/</span>}
                {crumb.href ? <Link href={crumb.href} className="text-[#33a7f5]">{crumb.label}</Link> : <span className="text-[#555653]">{crumb.label}</span>}
              </span>
            ))}
          </nav>
        </div>
        {action}
      </div>
      <div className="mx-4 mb-8 flex flex-1 flex-col gap-4 rounded-[32px] border border-[#e4e4e4] bg-white p-3 sm:mx-5 sm:p-4">{children}</div>
    </main>
  );
}

export function Modal({ title, onClose, busy, children }: { title: string; onClose: () => void; busy: boolean; children: ReactNode }) {
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [busy, onClose]);
  return (
    <div className={`${inter.className} fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4`} onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={title} className="my-auto w-full max-w-[678px] overflow-hidden rounded-[20px] bg-white text-[#171918]">
        <div className="relative flex h-[120px] items-center justify-center bg-gradient-to-b from-[#e9e9e9] to-white px-14">
          <h2 className="text-center text-2xl font-medium">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} disabled={busy} className="absolute right-6 top-12 flex size-8 items-center justify-center text-2xl leading-none text-[#555653]">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const fieldClass = "h-[60px] w-full rounded-xl border border-[#d5d7da] bg-white px-[14px] text-base outline-none placeholder:text-[#717680] focus:border-[#33a7f5] disabled:bg-[#f9f9f9]";

export function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`flex flex-col gap-2 text-sm font-medium text-[#414651] ${className}`}>{label}{children}</label>;
}

export function ModalActions({ busy, error, submitLabel, onCancel, secondary }: { busy: boolean; error: string; submitLabel: string; onCancel: () => void; secondary?: { label: string; onClick: () => void } }) {
  return (
    <div className="flex flex-col gap-3 border-t border-[#e9eaeb] p-6">
      {error && <p role="alert" className="text-sm text-[#af4b4b]">{error}</p>}
      <div className="flex gap-3">
        <button type="button" onClick={onCancel} disabled={busy} className="h-[60px] flex-1 rounded-xl border border-[#d5d7da] text-base font-medium">Cancel</button>
        {secondary && <button type="submit" onClick={secondary.onClick} disabled={busy} className="h-[60px] flex-1 rounded-xl border border-[#33a7f5] text-base font-medium text-[#33a7f5]">{secondary.label}</button>}
        <button type="submit" disabled={busy} className="h-[60px] flex-1 rounded-xl bg-[#33a7f5] text-base font-medium text-white transition-colors hover:bg-[#1f97e8] disabled:opacity-60">{busy ? "Saving..." : submitLabel}</button>
      </div>
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const styles: Record<string, [string, string]> = {
    completed: ["Success", "bg-[#edf7ee] text-[#11b01e]"],
    pending: ["Processing", "bg-[#f4f4f4] text-[#555653]"],
    failed: ["Failed", "bg-[#f7eded] text-[#af4b4b]"],
    reversed: ["Returned", "bg-[#f7eded] text-[#af4b4b]"],
  };
  const [label, className] = styles[status] ?? [status, "bg-[#f4f4f4] text-[#555653]"];
  return <span className={`rounded-[20px] px-1.5 py-1 text-xs font-medium leading-[1.4] ${className}`}>{label}</span>;
}
