"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ACCENTS, Field, Modal, ModalActions, api, fieldClass, type BeneficiarySummary, type WalletSummary } from "@/app/components/destination-ui";
import { SETUP_ACCENT_COLORS, SETUP_BANKS, SETUP_CATEGORIES } from "@/lib/setup-config";

export function WalletForm({ wallet, onClose, onSaved }: { wallet?: WalletSummary; onClose: () => void; onSaved: (ruleFor?: string) => void }) {
  const thenRule = useRef(false);
  const [name, setName] = useState(wallet?.name ?? "");
  const [category, setCategory] = useState(wallet?.category ?? "Emergency");
  const [accentColor, setAccentColor] = useState(wallet?.accentColor ?? "Green");
  const [noTarget, setNoTarget] = useState(wallet ? wallet.targetKobo === null : false);
  const [target, setTarget] = useState(wallet?.targetKobo ? String(Number(wallet.targetKobo) / 100) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!noTarget && !target.trim()) return setError("Enter a target amount, or choose no target.");
    setBusy(true);
    setError("");
    try {
      const saved = await api<{ id?: string }>(wallet ? `/api/wallets/${wallet.id}` : "/api/wallets", wallet ? "PATCH" : "POST", { name, category, accentColor, targetAmount: noTarget ? null : Number(target) });
      onSaved(thenRule.current && saved.id ? `wallet:${saved.id}` : undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
      setBusy(false);
      thenRule.current = false;
    }
  }

  return (
    <Modal title={wallet ? "Edit Wallet" : "Create New Wallet"} onClose={onClose} busy={busy}>
      <form onSubmit={submit}>
        <div className="grid gap-5 p-6 sm:grid-cols-2">
          <Field label="Wallet Name *"><input required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g Children school fees" className={fieldClass} /></Field>
          <Field label="Select Category">
            <select value={category} onChange={(event) => setCategory(event.target.value)} className={fieldClass}>{SETUP_CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select>
          </Field>
          <div className="flex flex-col gap-2">
            <Field label="Budget Target Amount (₦)"><input inputMode="decimal" value={noTarget ? "" : target} disabled={noTarget} onChange={(event) => setTarget(event.target.value.replace(/[^\d.]/g, ""))} placeholder="e.g ₦1,500,000" className={fieldClass} /></Field>
            <label className="flex items-center gap-2 text-sm font-medium text-[#414651]"><input type="checkbox" checked={noTarget} onChange={(event) => setNoTarget(event.target.checked)} className="size-4" />No Targeted Amount</label>
          </div>
          <Field label="Accent Color">
            <span className="relative">
              <i aria-hidden="true" className="pointer-events-none absolute left-[14px] top-1/2 size-[30px] -translate-y-1/2 rounded-full" style={{ backgroundColor: ACCENTS[accentColor] }} />
              <select value={accentColor} onChange={(event) => setAccentColor(event.target.value)} className={`${fieldClass} pl-[54px]`}>{SETUP_ACCENT_COLORS.map((item) => <option key={item}>{item}</option>)}</select>
            </span>
          </Field>
        </div>
        <ModalActions busy={busy} error={error} submitLabel={wallet ? "Save changes" : "Save"} onCancel={onClose} secondary={wallet ? undefined : { label: "Create Rule", onClick: () => { thenRule.current = true; } }} />
      </form>
    </Modal>
  );
}

export function BeneficiaryForm({ beneficiary, onClose, onSaved }: { beneficiary?: BeneficiarySummary; onClose: () => void; onSaved: (ruleFor?: string) => void }) {
  const thenRule = useRef(false);
  const [bankName, setBankName] = useState(beneficiary?.bankName ?? "");
  const [accountNumber, setAccountNumber] = useState("");
  const [category, setCategory] = useState(beneficiary?.category ?? "Emergency");
  const [narration, setNarration] = useState(beneficiary?.narration ?? "");
  const [lookup, setLookup] = useState<{ key: string; name?: string; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Name enquiry as soon as a bank and all ten digits are in, so the user can check who they are paying.
  const lookupKey = bankName && accountNumber.length === 10 ? `${bankName}:${accountNumber}` : "";
  useEffect(() => {
    if (!lookupKey) return;
    let current = true;
    api<{ accountName: string }>("/api/beneficiaries/resolve", "POST", { bankName, accountNumber })
      .then((data) => { if (current) setLookup({ key: lookupKey, name: data.accountName }); })
      .catch((cause) => { if (current) setLookup({ key: lookupKey, error: cause instanceof Error ? cause.message : "We could not check that account." }); });
    return () => { current = false; };
  }, [lookupKey, bankName, accountNumber]);
  const resolved = lookup?.key === lookupKey ? lookup : null;
  const keepingAccount = Boolean(beneficiary) && !accountNumber;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!keepingAccount && !resolved?.name) return setError(resolved?.error ?? "Enter a 10-digit account number and wait for the account name.");
    setBusy(true);
    setError("");
    try {
      const saved = await api<{ id?: string }>(beneficiary ? `/api/beneficiaries/${beneficiary.id}` : "/api/beneficiaries", beneficiary ? "PATCH" : "POST", { bankName, accountNumber, category, narration });
      onSaved(thenRule.current && saved.id ? `beneficiary:${saved.id}` : undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
      setBusy(false);
      thenRule.current = false;
    }
  }

  return (
    <Modal title={beneficiary ? "Edit Recipient/Beneficiary" : "Add Recipient/Beneficiary"} onClose={onClose} busy={busy}>
      <form onSubmit={submit}>
        <div className="grid gap-5 p-6 sm:grid-cols-2">
          <Field label="Bank Name *" className="sm:col-span-2">
            <select required value={bankName} onChange={(event) => setBankName(event.target.value)} className={fieldClass}>
              <option value="" disabled>e.g Access bank</option>
              {SETUP_BANKS.map((item) => <option key={item}>{item}</option>)}
            </select>
          </Field>
          <div className="flex flex-col gap-2">
            <Field label="Account Number (10 Digits)"><input inputMode="numeric" maxLength={10} value={accountNumber} onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, ""))} placeholder={beneficiary ? `${beneficiary.maskedAccountNumber} (unchanged)` : "e.g 1234567898"} className={fieldClass} /></Field>
            <p aria-live="polite" className={`min-h-5 text-sm ${resolved?.error ? "text-[#af4b4b]" : "text-[#11b01e]"}`}>
              {resolved?.name ? `${resolved.name} ✓` : resolved?.error ?? (lookupKey ? "Checking account..." : keepingAccount ? beneficiary?.accountName : "")}
            </p>
          </div>
          <Field label="Select Category">
            <select value={category} onChange={(event) => setCategory(event.target.value)} className={fieldClass}>{SETUP_CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select>
          </Field>
          <Field label="Payment Narration / Reference Note (optional)" className="sm:col-span-2"><input maxLength={100} value={narration} onChange={(event) => setNarration(event.target.value)} placeholder="e.g., payment for rent" className={fieldClass} /></Field>
        </div>
        <ModalActions busy={busy} error={error} submitLabel={beneficiary ? "Save changes" : "Save"} onCancel={onClose} secondary={beneficiary ? undefined : { label: "Create Rule", onClick: () => { thenRule.current = true; } }} />
      </form>
    </Modal>
  );
}

export function ConfirmRemove({ name, url, message = "Any split rule that sends money here will be switched off. Past transactions are kept.", onClose, onRemoved }: { name: string; url: string; message?: string; onClose: () => void; onRemoved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(url, "DELETE");
      onRemoved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }
  return (
    <Modal title={`Remove ${name}?`} onClose={onClose} busy={busy}>
      <form onSubmit={submit}>
        <p className="px-6 pb-6 text-center text-base text-[#555653]">{message}</p>
        <ModalActions busy={busy} error={error} submitLabel="Remove" onCancel={onClose} />
      </form>
    </Modal>
  );
}
