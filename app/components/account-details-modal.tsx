"use client";

import { useEffect, useState, type FormEvent } from "react";

export type CollectionAccount = {
  accountName: string;
  bankAccounts: { bankCode: string; bankName: string; accountNumber: string; accountName: string }[];
};

const inputClass = "mt-1.5 h-11 w-full rounded-lg border border-[#dbe1e8] bg-white px-3 text-sm text-[#101010] outline-none placeholder:text-[#9aa5b2] focus:border-[#33a7f5] focus:ring-2 focus:ring-[#33a7f5]/15";

export default function AccountDetailsModal({ account, onOpened, onClose }: { account: CollectionAccount | null; onOpened: (account: CollectionAccount) => void; onClose: () => void }) {
  const [idType, setIdType] = useState<"bvn" | "nin">("bvn");
  const [idNumber, setIdNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  async function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/collection-account", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idType, idNumber }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "We could not open your salary account.");
      setIdNumber("");
      onOpened(body.account);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not open your salary account.");
    } finally { setBusy(false); }
  }

  async function copy(accountNumber: string) {
    try {
      await navigator.clipboard.writeText(accountNumber);
      setCopied(accountNumber);
    } catch {
      setCopied("");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-6 backdrop-blur-[3px]" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="account-details-title" className="max-h-[calc(100svh-3rem)] w-full max-w-[440px] overflow-y-auto rounded-[14px] bg-white p-6 text-[#101010] shadow-[0_24px_80px_rgba(0,0,0,.3)]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="account-details-title" className="text-lg font-medium">Salary account</h2>
            <p className="mt-1 text-sm leading-5 text-[#555653]">{account ? "Give these details to your employer. Money paid in here is split by your rules." : "Get a dedicated account number for your salary."}</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="-mr-1 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xl leading-none text-[#555653] hover:bg-[#f4f5f6]">×</button>
        </div>

        {account ? (
          <ul className="mt-5 flex flex-col gap-3">
            {account.bankAccounts.map((bank) => (
              <li key={bank.accountNumber} className="flex items-center justify-between gap-3 rounded-xl border border-[#e4e8ec] p-4">
                <div className="min-w-0">
                  <p className="text-xs text-[#555653]">{bank.bankName}</p>
                  <p className="mt-1 text-xl font-semibold tracking-wide">{bank.accountNumber}</p>
                  <p className="mt-1 truncate text-xs text-[#555653]">{account.accountName}</p>
                </div>
                <button type="button" onClick={() => copy(bank.accountNumber)} className="shrink-0 rounded-lg border border-[#e4e8ec] px-3 py-2 text-xs font-medium text-[#33a7f5] hover:bg-[#f6f9fb]">{copied === bank.accountNumber ? "Copied" : "Copy"}</button>
              </li>
            ))}
          </ul>
        ) : (
          <form onSubmit={open} className="mt-5">
            <div className="inline-flex rounded-lg bg-[#f4f5f6] p-1" role="group" aria-label="Identity number type">
              {(["bvn", "nin"] as const).map((type) => (
                <button key={type} type="button" aria-pressed={idType === type} onClick={() => setIdType(type)} className={`rounded-md px-4 py-2 text-xs ${idType === type ? "bg-white text-[#101010] shadow-sm" : "text-[#77838f] hover:text-[#101010]"}`}>{type.toUpperCase()}</button>
              ))}
            </div>
            <label className="mt-4 block text-xs font-medium">
              {idType.toUpperCase()}
              <input className={inputClass} inputMode="numeric" autoComplete="off" maxLength={11} required value={idNumber} onChange={(event) => setIdNumber(event.target.value.replace(/\D/g, ""))} placeholder={`Enter your 11-digit ${idType.toUpperCase()}`} />
            </label>
            <p className="mt-2 text-[11px] leading-relaxed text-[#74808e]">The bank needs this to issue the account. It is sent to the bank and not stored by PaySplit.</p>
            {error && <p role="alert" className="mt-3 text-sm text-[#af4b4b]">{error}</p>}
            <button disabled={busy || idNumber.length !== 11} className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-lg bg-[#33a7f5] px-5 text-sm font-medium text-white transition-colors hover:bg-[#1f97e8] disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Opening account..." : "Get account number"}</button>
          </form>
        )}
      </section>
    </div>
  );
}
