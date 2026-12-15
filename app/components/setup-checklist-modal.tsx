"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { SETUP_STEPS, SETUP_STEP_LABELS, type SetupStep } from "@/lib/setup-config";

type WalletChoice = { name: string; allocation: number };
type Recipient = { name: string; destination: string; allocation: number };
type SetupFormData = {
  income?: { employer: string; salaryAmount: number; payday: number };
  wallets?: WalletChoice[];
  recipients?: Recipient[];
  rules?: { timing: "payday" | "next_business_day"; remainder: "salary_account" | "savings_pocket"; emailNotifications: boolean };
  review?: { confirmed: boolean };
};

export type SetupState = {
  formData: SetupFormData;
  completedSteps: SetupStep[];
  skippedSteps: SetupStep[];
  currentStep: SetupStep;
  status: "incomplete" | "completed";
  updatedAt?: string;
};

type Props = {
  initialSetup: SetupState | null;
  onClose: () => void;
  onStateChange: (setup: SetupState) => void;
};

const blankSetup: SetupState = { formData: {}, completedSteps: [], skippedSteps: [], currentStep: "income", status: "incomplete" };
const walletOptions = [
  { name: "Emergency Buffer", detail: "Cover the unexpected" },
  { name: "Wealth Pocket", detail: "Build your investments" },
  { name: "Holiday Fund", detail: "Save for time away" },
  { name: "Daily Spending", detail: "Keep everyday money aside" },
];
const fieldClass = "mt-1.5 h-11 w-full rounded-lg border border-[#dce2e9] bg-white px-3 text-sm text-[#556274] outline-none transition focus:border-[#31a8f4] focus:ring-2 focus:ring-[#31a8f4]/15";
const buttonClass = "inline-flex h-11 items-center justify-center rounded-lg bg-[#31a8f4] px-5 text-sm font-medium text-white transition-colors hover:bg-[#1597e8] disabled:cursor-wait disabled:opacity-60";

function StepGlyph({ step, active, complete }: { step: SetupStep; active: boolean; complete: boolean }) {
  if (complete) return <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4"><path d="m4 10 4 4 8-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  const paths: Record<SetupStep, string> = {
    income: "M4 6h12v9H4z M7 4h6v2 M7 9h6 M7 12h3",
    wallets: "M3 7h14v10H3z M3 9h14 M6 5h8 M12 12h2",
    recipients: "M8 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M3 17c.4-3 2-4.5 5-4.5s4.6 1.5 5 4.5 M15 7h3 M16.5 5.5v3",
    rules: "M4 5h12 M4 10h12 M4 15h12 M7 3v4 M13 8v4 M9 13v4",
    review: "M5 3h8l3 3v11H5z M8 10h5 M8 13h5 M8 7h2",
  };
  return <svg aria-hidden="true" viewBox="0 0 20 20" className={`h-4 w-4 ${active ? "text-[#218fd0]" : "text-[#a0a7ad]"}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={paths[step]} /></svg>;
}

function formatNaira(amount: number) {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(amount || 0);
}

function ordinal(day: number) {
  const remainder10 = day % 10;
  const remainder100 = day % 100;
  const suffix = remainder10 === 1 && remainder100 !== 11 ? "st" : remainder10 === 2 && remainder100 !== 12 ? "nd" : remainder10 === 3 && remainder100 !== 13 ? "rd" : "th";
  return `${day}${suffix}`;
}

export default function SetupChecklistModal({ initialSetup, onClose, onStateChange }: Props) {
  const [setup, setSetup] = useState<SetupState>(initialSetup ?? blankSetup);
  const [step, setStep] = useState<SetupStep>(initialSetup?.currentStep ?? "income");
  const [employer, setEmployer] = useState(initialSetup?.formData.income?.employer ?? "");
  const [salaryAmount, setSalaryAmount] = useState(initialSetup?.formData.income ? String(initialSetup.formData.income.salaryAmount) : "");
  const [payday, setPayday] = useState(initialSetup?.formData.income ? String(initialSetup.formData.income.payday) : "");
  const [wallets, setWallets] = useState<WalletChoice[]>(initialSetup?.formData.wallets ?? []);
  const [recipients, setRecipients] = useState<Recipient[]>(initialSetup?.formData.recipients ?? []);
  const [timing, setTiming] = useState<"payday" | "next_business_day">(initialSetup?.formData.rules?.timing ?? "payday");
  const [remainder, setRemainder] = useState<"salary_account" | "savings_pocket">(initialSetup?.formData.rules?.remainder ?? "salary_account");
  const [emailNotifications, setEmailNotifications] = useState(initialSetup?.formData.rules?.emailNotifications ?? true);
  const [confirmed, setConfirmed] = useState(initialSetup?.formData.review?.confirmed ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [busy, onClose]);

  const stepIndex = SETUP_STEPS.indexOf(step);
  const salary = Number(salaryAmount) || 0;
  const walletTotal = wallets.reduce((total, wallet) => total + wallet.allocation, 0);
  const recipientTotal = recipients.reduce((total, recipient) => total + recipient.allocation, 0);
  const combinedAllocation = walletTotal + recipientTotal;
  const cardClass = "rounded-xl border border-[#e4e8ed] bg-white p-3 transition-colors";

  function updateState(next: SetupState) {
    setSetup(next);
    onStateChange(next);
  }

  async function save(action: "save" | "skip" | "finish" | "open", targetStep: SetupStep, data?: unknown) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, step: targetStep, data }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "We could not save your setup progress.");
      updateState(body.setup as SetupState);
      setStep(body.setup.currentStep);
      if (action === "open") hydrate(body.setup.formData);
      if (action === "finish") setConfirmed(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not save your setup progress.");
    } finally { setBusy(false); }
  }

  function hydrate(data: SetupFormData) {
    if (data.income) {
      setEmployer(data.income.employer);
      setSalaryAmount(String(data.income.salaryAmount));
      setPayday(String(data.income.payday));
    }
    if (data.wallets) setWallets(data.wallets);
    if (data.recipients) setRecipients(data.recipients);
    if (data.rules) {
      setTiming(data.rules.timing);
      setRemainder(data.rules.remainder);
      setEmailNotifications(data.rules.emailNotifications);
    }
    if (data.review) setConfirmed(data.review.confirmed);
  }

  function getStepData(targetStep: SetupStep) {
    if (targetStep === "income") return { employer, salaryAmount: salary, payday: Number(payday) };
    if (targetStep === "wallets") return { wallets };
    if (targetStep === "recipients") return { recipients };
    if (targetStep === "rules") return { timing, remainder, emailNotifications };
    return { confirmed };
  }

  async function submitStep(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === "review") {
      await save("finish", step, { confirmed });
      return;
    }
    await save("save", step, getStepData(step));
  }

  async function previous() {
    if (stepIndex === 0) return;
    const targetStep = SETUP_STEPS[stepIndex - 1];
    await save("open", targetStep);
  }

  async function chooseStep(targetStep: SetupStep) {
    if (targetStep === step || (!setup.completedSteps.includes(targetStep) && !setup.skippedSteps.includes(targetStep))) return;
    await save("open", targetStep);
  }

  const selectedSummary = useMemo(() => {
    return {
      income: setup.formData.income ?? { employer: "Not provided", salaryAmount: 0, payday: 0 },
      wallets: setup.formData.wallets ?? [],
      recipients: setup.formData.recipients ?? [],
      rules: setup.formData.rules ?? { timing, remainder, emailNotifications },
    };
  }, [setup.formData, timing, remainder, emailNotifications]);
  const earlierStepsComplete = SETUP_STEPS.slice(0, -1).every((item) => setup.completedSteps.includes(item));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/55 px-3 py-5 backdrop-blur-[5px] sm:px-6" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="setup-title" className="my-auto w-full max-w-[520px] overflow-hidden rounded-[14px] border border-white/70 bg-white shadow-[0_24px_90px_rgba(0,0,0,.38)]">
        <div className="relative bg-[radial-gradient(ellipse_at_50%_-20%,#ffffff_0%,#f7f8f8_60%,#eceeef_100%)] px-5 pb-4 pt-5 sm:px-8 sm:pt-6">
          <button type="button" aria-label="Close checklist" onClick={onClose} className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-lg text-[#66717c] transition hover:bg-black/5" disabled={busy}>×</button>
          <div className="text-center">
            <h1 id="setup-title" className="text-lg font-semibold tracking-[-.02em] text-[#17202a]">{setup.status === "completed" ? "Salary Partitions Activated" : "Configure your Salary Partitions"}</h1>
            <p className="mt-1 text-xs text-[#6b7580]">{setup.status === "completed" ? "Your setup is saved and ready." : "Complete 5 steps to activate automated payroll distribution."}</p>
          </div>

          <div className="relative mx-auto mt-5 grid max-w-[380px] grid-cols-5">
            <div className="absolute left-[10%] right-[10%] top-[13px] h-px bg-[#d9e2e8]" />
            <div className="absolute left-[10%] top-[13px] h-px bg-[#31a8f4] transition-all" style={{ width: `${(Math.max(0, stepIndex) / 4) * 80}%` }} />
            {SETUP_STEPS.map((item) => {
              const active = item === step && setup.status !== "completed";
              const complete = setup.completedSteps.includes(item) || (setup.status === "completed" && item === "review");
              const canOpen = setup.completedSteps.includes(item) || setup.skippedSteps.includes(item);
              return <button key={item} type="button" onClick={() => void chooseStep(item)} disabled={!canOpen || busy || setup.status === "completed"} className={`relative z-10 flex flex-col items-center gap-1.5 text-center ${canOpen ? "cursor-pointer" : "cursor-default"}`}>
                <span className={`flex h-[28px] w-[28px] items-center justify-center rounded-lg border ${active ? "border-[#c5e9ff] bg-[#eaf7ff]" : complete ? "border-[#dceee5] bg-[#f0faf4]" : "border-[#eceeef] bg-[#f6f7f8]"}`}><StepGlyph step={item} active={active} complete={complete} /></span>
                <span className={`text-[10px] font-medium ${active ? "text-[#252e37]" : complete ? "text-[#66717b]" : "text-[#a1a8ad]"}`}>{item === "income" ? "Income" : item === "wallets" ? "Wallets" : item === "recipients" ? "Recipients" : item === "rules" ? "Rules" : "Activate"}</span>
                <span className="text-[9px] leading-none text-[#8b949c]">{SETUP_STEP_LABELS[item]}</span>
              </button>;
            })}
          </div>
        </div>

        {setup.status === "completed" ? (
          <div className="px-6 pb-6 pt-3 sm:px-8">
            <div className="rounded-xl border border-[#dcefe4] bg-[#f4fbf7] p-5 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#e0f5e9] text-[#1e9c5c]"><StepGlyph step="review" active={false} complete /></span>
              <h2 className="mt-3 text-base font-semibold text-[#1c2b24]">Your salary split is ready</h2>
              <p className="mt-1 text-xs text-[#6c7a72]">Setup preferences are saved. No money movement is performed in this demo.</p>
            </div>
            <button type="button" onClick={onClose} className={`${buttonClass} mt-5 w-full`}>Go to Dashboard</button>
          </div>
        ) : (
          <form onSubmit={submitStep} className="px-5 pb-5 sm:px-8 sm:pb-6">
            <div className="min-h-[220px]">
              {step === "income" && <>
                <h2 className="text-sm font-semibold text-[#151b20]">Salary Income Source</h2>
                <div className="mt-4 space-y-3">
                  <label className="block text-[11px] font-medium text-[#26313b]">Employer<input className={fieldClass} required minLength={2} maxLength={120} value={employer} onChange={(event) => setEmployer(event.target.value)} placeholder="Enter employer name" /></label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-[11px] font-medium text-[#26313b]">Monthly Salary Amount<span className="relative mt-1.5 block"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[#8290a0]">₦</span><input className={`${fieldClass} mt-0 pl-7`} required type="number" step="any" value={salaryAmount} onChange={(event) => setSalaryAmount(event.target.value)} placeholder="Enter monthly salary" /></span></label>
                    <label className="block text-[11px] font-medium text-[#26313b]">Expected Payday Day of Month<select className={fieldClass} required value={payday} onChange={(event) => setPayday(event.target.value)}><option value="" disabled>Select payday</option>{Array.from({ length: 31 }, (_, index) => <option key={index + 1} value={index + 1}>{ordinal(index + 1)}</option>)}</select></label>
                  </div>
                </div>
              </>}

              {step === "wallets" && <>
                <h2 className="text-sm font-semibold text-[#151b20]">Create your Savings Pockets</h2>
                <p className="mt-1 text-xs text-[#75808c]">Choose where part of each salary payment should be set aside.</p>
                <div className="mt-3 space-y-2">
                  {walletOptions.map((option) => {
                    const selected = wallets.find((wallet) => wallet.name === option.name);
                    return <div key={option.name} className={`${cardClass} flex items-center gap-3 ${selected ? "border-[#a6daf8] bg-[#f5fbff]" : ""}`}>
                      <input type="checkbox" aria-label={`Add ${option.name}`} checked={Boolean(selected)} onChange={(event) => setWallets((current) => event.target.checked ? [...current, { name: option.name, allocation: 10 }] : current.filter((wallet) => wallet.name !== option.name))} className="h-4 w-4 accent-[#31a8f4]" />
                      <div className="min-w-0 flex-1"><p className="text-xs font-medium text-[#26313b]">{option.name}</p><p className="mt-0.5 text-[10px] text-[#84909a]">{option.detail}</p></div>
                      {selected && <label className="flex items-center gap-1 text-[10px] text-[#75808c]"><input aria-label={`${option.name} allocation percentage`} type="number" min="1" max="100" value={selected.allocation} onChange={(event) => setWallets((current) => current.map((wallet) => wallet.name === option.name ? { ...wallet, allocation: Number(event.target.value) } : wallet))} className="h-8 w-14 rounded-md border border-[#dce2e9] px-2 text-center text-xs text-[#34404a]" />%</label>}
                    </div>;
                  })}
                </div>
                <p className={`mt-2 text-right text-[10px] ${combinedAllocation > 100 ? "text-[#bd4248]" : "text-[#84909a]"}`}>{combinedAllocation}% overall salary allocation · up to 100%</p>
              </>}

              {step === "recipients" && <>
                <h2 className="text-sm font-semibold text-[#151b20]">Add Beneficiaries</h2>
                <p className="mt-1 text-xs text-[#75808c]">Set aside part of your salary for people you support.</p>
                <div className="mt-3 max-h-[205px] space-y-2 overflow-y-auto pr-1">
                  {recipients.map((recipient, index) => <div key={index} className="grid gap-2 rounded-xl border border-[#e4e8ed] p-3 sm:grid-cols-[1fr_1fr_76px_30px]">
                    <input aria-label="Beneficiary name" className="h-9 rounded-md border border-[#dce2e9] px-2 text-xs outline-none focus:border-[#31a8f4]" placeholder="Full name" value={recipient.name} onChange={(event) => setRecipients((current) => current.map((item, i) => i === index ? { ...item, name: event.target.value } : item))} />
                    <input aria-label="Destination label" className="h-9 rounded-md border border-[#dce2e9] px-2 text-xs outline-none focus:border-[#31a8f4]" placeholder="Wallet / account label" value={recipient.destination} onChange={(event) => setRecipients((current) => current.map((item, i) => i === index ? { ...item, destination: event.target.value } : item))} />
                    <span className="flex h-9 items-center gap-1 rounded-md border border-[#dce2e9] px-2"><input aria-label="Beneficiary allocation percentage" type="number" min="1" max="100" value={recipient.allocation} onChange={(event) => setRecipients((current) => current.map((item, i) => i === index ? { ...item, allocation: Number(event.target.value) } : item))} className="w-full text-xs outline-none" /><span className="text-[10px] text-[#87929c]">%</span></span>
                    <button type="button" onClick={() => setRecipients((current) => current.filter((_, i) => i !== index))} className="h-9 rounded-md text-lg text-[#8c969e] hover:bg-[#f5f7f8]" aria-label="Remove beneficiary">×</button>
                  </div>)}
                </div>
                <button type="button" disabled={recipients.length >= 10} onClick={() => setRecipients((current) => [...current, { name: "", destination: "", allocation: 10 }])} className="mt-3 text-xs font-medium text-[#178ed4] hover:text-[#0876b7]">+ Add beneficiary</button>
                <p className={`mt-1 text-right text-[10px] ${combinedAllocation > 100 ? "text-[#bd4248]" : "text-[#84909a]"}`}>{combinedAllocation}% overall salary allocation · up to 100%</p>
              </>}

              {step === "rules" && <>
                <h2 className="text-sm font-semibold text-[#151b20]">Choose your Split Strategy</h2>
                <p className="mt-1 text-xs text-[#75808c]">Decide when your saved preferences should be applied.</p>
                <fieldset className="mt-4 space-y-2"><legend className="mb-2 text-[11px] font-medium text-[#26313b]">When should the split run?</legend>
                  {[{ value: "payday" as const, title: "On payday", detail: "Apply the split when your salary arrives" }, { value: "next_business_day" as const, title: "Next business day", detail: "Apply it on the next working day" }].map((option) => <label key={option.value} className={`${cardClass} flex cursor-pointer items-start gap-3 ${timing === option.value ? "border-[#a6daf8] bg-[#f5fbff]" : ""}`}><input type="radio" name="timing" checked={timing === option.value} onChange={() => setTiming(option.value)} className="mt-0.5 accent-[#31a8f4]" /><span><span className="block text-xs font-medium text-[#26313b]">{option.title}</span><span className="mt-0.5 block text-[10px] text-[#84909a]">{option.detail}</span></span></label>)}
                </fieldset>
                <label className="mt-4 flex items-start gap-2 text-xs text-[#566270]"><input type="checkbox" checked={emailNotifications} onChange={(event) => setEmailNotifications(event.target.checked)} className="mt-0.5 accent-[#31a8f4]" />Email me when a split is prepared</label>
                <label className="mt-4 block text-[11px] font-medium text-[#26313b]">Where should the remaining balance stay?<select className={fieldClass} value={remainder} onChange={(event) => setRemainder(event.target.value as typeof remainder)}><option value="salary_account">Leave it in my salary account</option><option value="savings_pocket">Move it to a savings pocket</option></select></label>
              </>}

              {step === "review" && <>
                <h2 className="text-sm font-semibold text-[#151b20]">Review your Salary Partitions</h2>
                <p className="mt-1 text-xs text-[#75808c]">Check your setup before saving it to your dashboard.</p>
                <div className="mt-4 divide-y divide-[#edf0f2] rounded-xl border border-[#e4e8ed] px-3">
                  <div className="flex items-center justify-between gap-3 py-2.5 text-xs"><span className="text-[#77838d]">Employer</span><span className="font-medium text-[#26313b]">{selectedSummary.income.employer}</span></div>
                  <div className="flex items-center justify-between gap-3 py-2.5 text-xs"><span className="text-[#77838d]">Monthly salary</span><span className="font-medium text-[#26313b]">{formatNaira(selectedSummary.income.salaryAmount)}</span></div>
                  <div className="flex items-center justify-between gap-3 py-2.5 text-xs"><span className="text-[#77838d]">Payday</span><span className="font-medium text-[#26313b]">{selectedSummary.income.payday ? `${ordinal(selectedSummary.income.payday)} of the month` : "Not provided"}</span></div>
                  <div className="py-2.5 text-xs"><p className="text-[#77838d]">Savings pockets</p><p className="mt-1 font-medium text-[#26313b]">{selectedSummary.wallets.length ? selectedSummary.wallets.map((wallet) => `${wallet.name} ${wallet.allocation}%`).join(" · ") : "None added"}</p></div>
                  <div className="py-2.5 text-xs"><p className="text-[#77838d]">Beneficiaries</p><p className="mt-1 font-medium text-[#26313b]">{selectedSummary.recipients.length ? selectedSummary.recipients.map((recipient) => `${recipient.name} ${recipient.allocation}%`).join(" · ") : "None added"}</p></div>
                  <div className="flex items-center justify-between gap-3 py-2.5 text-xs"><span className="text-[#77838d]">Split timing</span><span className="font-medium text-[#26313b]">{selectedSummary.rules.timing === "payday" ? "On payday" : "Next business day"}</span></div>
                </div>
                <label className="mt-4 flex items-start gap-2 text-[11px] leading-relaxed text-[#596573]"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-0.5 accent-[#31a8f4]" />I confirm these salary split preferences are correct.</label>
                {!earlierStepsComplete && <p className="mt-2 text-[10px] text-[#9a6b25]">Complete the skipped sections before activating. Select a skipped step above or go back to finish it.</p>}
                <p className="mt-2 text-[10px] text-[#929ba4]">Demo setup only. Saving these preferences does not move money or create real bank instructions.</p>
              </>}
            </div>

            {error && <p role="alert" className="mt-3 text-xs text-[#b43e45]">{error}</p>}
            <div className="mt-5 flex items-center gap-2 border-t border-[#edf0f2] pt-4">
              {stepIndex > 0 ? <button type="button" onClick={() => void previous()} disabled={busy} className="h-11 flex-1 rounded-lg border border-[#dce2e9] bg-white text-xs text-[#495563] transition-colors hover:bg-[#f8fafb] disabled:opacity-50">Back</button> : <button type="button" onClick={onClose} disabled={busy} className="h-11 flex-1 rounded-lg border border-[#dce2e9] bg-white text-xs text-[#495563] transition-colors hover:bg-[#f8fafb] disabled:opacity-50">Close</button>}
              {step !== "review" && <button type="button" onClick={() => void save("skip", step)} disabled={busy} className="h-11 flex-1 rounded-lg border border-[#dce2e9] bg-white text-xs text-[#495563] transition-colors hover:bg-[#f8fafb] disabled:opacity-50">Skip</button>}
              <button type="submit" disabled={busy || ((step === "wallets" || step === "recipients") && combinedAllocation > 100) || (step === "review" && (!confirmed || !earlierStepsComplete))} className={`${buttonClass} flex-1`}>{busy ? "Saving..." : step === "review" ? "Activate Salary Splits" : "Next"}</button>
            </div>
            <p className="mt-3 text-center text-[9px] text-[#98a1a8]">Your progress saves as you go.</p>
          </form>
        )}
      </section>
    </div>
  );
}
