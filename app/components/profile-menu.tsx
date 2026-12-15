"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type Profile = { firstName: string; lastName: string; kycStatus: string };
type Account = { accountName: string; bankAccounts: { bankName: string; accountNumber: string }[] } | null;

const read = (url: string) => fetch(url, { cache: "no-store" }).then((response) => (response.ok ? response.json() : null)).catch(() => null);

/** The header's profile button and the account card it opens. */
export default function ProfileMenu({ firstName }: { firstName: string }) {
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [account, setAccount] = useState<Account>(null);
  const [copied, setCopied] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void Promise.all([read("/api/profile"), read("/api/collection-account")]).then(([nextProfile, collection]) => {
      if (!live) return;
      setProfile(nextProfile);
      setAccount(collection?.account ?? null);
    });
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const onDown = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => { live = false; window.removeEventListener("keydown", onKey); window.removeEventListener("mousedown", onDown); };
  }, [open]);

  async function logOut() {
    setLeaving(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    window.location.replace("/");
  }

  const bank = account?.bankAccounts[0];
  const fullName = profile ? `${profile.firstName} ${profile.lastName}`.trim() : firstName;
  const initial = (firstName || "P").slice(0, 1).toUpperCase();

  return (
    <div ref={root} className="relative">
      <button type="button" aria-label="Profile" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="flex h-10 items-center gap-2 rounded-xl border border-[#e4e4e4] px-3 text-sm transition-colors hover:bg-[#f9f9f9]">
        <span className="flex size-[23px] items-center justify-center rounded-full bg-[#eaf6ff] text-[11px] font-semibold text-[#33a7f5]">{initial}</span>
        {firstName}
      </button>
      {open && (
        <div role="dialog" aria-label="Your account" className="absolute right-0 top-12 z-10 w-[min(400px,calc(100vw-32px))] rounded-[20px] border border-[#e4e4e4] bg-white text-[#171918] shadow-[0_16px_40px_-12px_#00000040]">
          <div className="flex items-center gap-3 border-b border-[#e9eaeb] p-6">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#eaf6ff] text-base font-semibold text-[#33a7f5]">{initial}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-semibold leading-tight">{fullName}</p>
              <p className="text-xs text-[#717680]">{profile?.kycStatus === "completed" ? "Verified" : "Not verified"}</p>
            </div>
            <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="flex size-8 items-center justify-center text-2xl leading-none text-[#555653]">×</button>
          </div>
          <div className="flex flex-col gap-4 border-b border-[#e9eaeb] p-6 text-sm">
            {bank ? <>
              <div>
                <p className="text-xs text-[#717680]">Account Number:</p>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-2xl font-medium tracking-wide">{bank.accountNumber}</p>
                  <button type="button" onClick={() => { void navigator.clipboard.writeText(bank.accountNumber).then(() => setCopied(true)).catch(() => undefined); }} className="rounded-lg border border-[#e4e4e4] px-3 py-1.5 text-xs font-medium text-[#11b01e]">{copied ? "Copied" : "Copy"}</button>
                </div>
              </div>
              <div><p className="text-xs text-[#717680]">Account Name:</p><p className="font-medium">{account?.accountName}</p></div>
              <div><p className="text-xs text-[#717680]">Bank Name:</p><p className="font-medium">{bank.bankName} / PaySplit</p></div>
            </> : <p className="text-[#555653]">You do not have a salary account number yet. Get one from the dashboard.</p>}
          </div>
          <div className="flex gap-3 p-6">
            <button type="button" onClick={logOut} disabled={leaving} className="h-[52px] flex-1 rounded-xl border border-[#d5d7da] text-sm font-medium disabled:opacity-60">{leaving ? "Logging out..." : "Log Out"}</button>
            <Link href="/settings" onClick={() => setOpen(false)} className="flex h-[52px] flex-1 items-center justify-center rounded-xl bg-[#33a7f5] text-sm font-medium text-white transition-colors hover:bg-[#1f97e8]">View Profile</Link>
          </div>
        </div>
      )}
    </div>
  );
}
