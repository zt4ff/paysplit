"use client";

import { useEffect, useState, type FormEvent } from "react";
import { SETUP_STEPS, SETUP_STEP_LABELS, type SetupStep } from "@/lib/setup-config";

type IncomeSetup = { employer: string; salaryAmount: number; payday: number };
type WalletSetup = { walletName: string; category: string; budgetTargetAmount: number | null; noTargetAmount: boolean; accentColor: string };
type RecipientSetup = { bankName: string; maskedAccountNumber: string; accountName: string; category: string; narration: string };
type RuleSetup = { ruleName: string; priority: number; destinationType: "wallet" | "beneficiary"; destinationName: string; allocationMethod: "fixed_amount" | "percentage"; allocationValue: number };
type SetupFormData = { income?: IncomeSetup; wallet?: WalletSetup; recipient?: RecipientSetup; rules?: RuleSetup; previousSetup?: Record<string, unknown> };

export type SetupState = {
  formData: SetupFormData;
  completedSteps: SetupStep[];
  skippedSteps: SetupStep[];
  currentStep: SetupStep;
  status: "incomplete" | "completed";
  updatedAt?: string;
};

type Props = { initialSetup: SetupState | null; onClose: () => void; onStateChange: (setup: SetupState) => void };

const stepsTopLabel: Record<SetupStep, string> = { income: "Income", wallets: "Wallets", recipients: "Recipients", rules: "Rules" };
const categories = ["Emergency", "Savings", "Investment", "Travel", "Education", "Other"];
const banks = ["Access Bank", "First Bank", "GTBank", "UBA", "Zenith Bank"];
const accentColors = [
  { name: "Green", value: "#0ab32d" }, { name: "Blue", value: "#31a8f4" },
  { name: "Purple", value: "#8e45df" }, { name: "Orange", value: "#f28a27" },
];
const fieldClass = "mt-1.5 h-11 w-full rounded-lg border border-[#dce2e9] bg-white px-3 text-sm text-[#556274] outline-none transition focus:border-[#31a8f4] focus:ring-2 focus:ring-[#31a8f4]/15";
const mainButton = "inline-flex h-11 items-center justify-center rounded-lg bg-[#31a8f4] px-5 text-sm font-medium text-white transition-colors hover:bg-[#1597e8] disabled:cursor-wait disabled:opacity-60";

function StepIcon({ step, active, complete }: { step: SetupStep; active: boolean; complete: boolean }) {
  const color = active || complete ? "#33A7F5" : "#c2c6ca";
  const icons: Record<SetupStep, { viewBox: string; paths: string[] }> = {
    income: { viewBox: "162 132 23 24", paths: [
      "M182.089 138.98C181.239 138.04 179.819 137.57 177.759 137.57H177.519V137.53C177.519 135.85 177.519 133.77 173.759 133.77H172.239C168.479 133.77 168.479 135.86 168.479 137.53V137.58H168.239C166.169 137.58 164.759 138.05 163.909 138.99C162.919 140.09 162.949 141.57 163.049 142.58L163.059 142.65L163.137 143.463C163.151 143.613 163.231 143.748 163.357 143.831C163.597 143.988 163.998 144.246 164.239 144.38C164.379 144.47 164.529 144.55 164.679 144.63C166.389 145.57 168.269 146.2 170.179 146.51C170.269 147.45 170.679 148.55 172.869 148.55C175.059 148.55 175.489 147.46 175.559 146.49C177.599 146.16 179.569 145.45 181.349 144.41C181.409 144.38 181.449 144.35 181.499 144.32C181.896 144.096 182.307 143.819 182.683 143.549C182.796 143.467 182.868 143.341 182.883 143.203L182.899 143.06L182.949 142.59C182.959 142.53 182.959 142.48 182.969 142.41C183.049 141.4 183.029 140.02 182.089 138.98ZM174.089 145.83C174.089 146.89 174.089 147.05 172.859 147.05C171.629 147.05 171.629 146.86 171.629 145.84V144.58H174.089V145.83ZM169.909 137.57V137.53C169.909 135.83 169.909 135.2 172.239 135.2H173.759C176.089 135.2 176.089 135.84 176.089 137.53V137.58H169.909V137.57Z",
      "M181.873 145.734C182.227 145.566 182.634 145.846 182.599 146.236L182.24 150.19C182.03 152.19 181.21 154.23 176.81 154.23H169.19C164.79 154.23 163.97 152.19 163.76 150.2L163.419 146.452C163.384 146.067 163.782 145.787 164.135 145.946C165.274 146.462 167.377 147.376 168.676 147.717C168.841 147.76 168.974 147.877 169.046 148.031C169.653 149.329 170.969 150.02 172.87 150.02C174.752 150.02 176.085 149.303 176.694 148.001C176.766 147.847 176.899 147.73 177.063 147.687C178.443 147.324 180.682 146.301 181.873 145.734Z",
    ] },
    wallets: { viewBox: "286 132 22 24", paths: [
      "M296.939 134.21L294.529 139.82H292.119C291.719 139.82 291.329 139.85 290.949 139.93L291.949 137.53L291.989 137.44L292.049 137.28C292.079 137.21 292.099 137.15 292.129 137.1C293.289 134.41 294.589 133.57 296.939 134.21Z",
      "M303.729 140.09L303.709 140.08C303.109 139.91 302.499 139.82 301.879 139.82H295.619L297.869 134.59L297.899 134.52C298.039 134.57 298.189 134.64 298.339 134.69L300.549 135.62C301.779 136.13 302.639 136.66 303.169 137.3C303.259 137.42 303.339 137.53 303.419 137.66C303.509 137.8 303.579 137.94 303.619 138.09C303.659 138.18 303.689 138.26 303.709 138.35C303.859 138.86 303.869 139.44 303.729 140.09Z",
      "M297.52 149.66H297.77C298.07 149.66 298.32 149.39 298.32 149.06C298.32 148.64 298.2 148.58 297.94 148.48L297.52 148.33V149.66Z",
      "M303.29 141.52C302.84 141.39 302.37 141.32 301.88 141.32H292.12C291.44 141.32 290.8 141.45 290.2 141.71C288.46 142.46 287.24 144.19 287.24 146.2V148.15C287.24 148.39 287.26 148.62 287.29 148.86C287.51 152.04 289.21 153.74 292.39 153.95C292.62 153.98 292.85 154 293.1 154H300.9C304.6 154 306.55 152.24 306.74 148.74C306.75 148.55 306.76 148.35 306.76 148.15V146.2C306.76 143.99 305.29 142.13 303.29 141.52ZM298.28 147.5C298.74 147.66 299.36 148 299.36 149.06C299.36 149.97 298.65 150.7 297.77 150.7H297.52V150.92C297.52 151.21 297.29 151.44 297 151.44C296.71 151.44 296.48 151.21 296.48 150.92V150.7H296.39C295.43 150.7 294.64 149.89 294.64 148.89C294.64 148.6 294.87 148.37 295.16 148.37C295.45 148.37 295.68 148.6 295.68 148.89C295.68 149.31 296 149.66 296.39 149.66H296.48V147.97L295.72 147.7C295.26 147.54 294.64 147.2 294.64 146.14C294.64 145.23 295.35 144.5 296.23 144.5H296.48V144.28C296.48 143.99 296.71 143.76 297 143.76C297.29 143.76 297.52 143.99 297.52 144.28V144.5H297.61C298.57 144.5 299.36 145.31 299.36 146.31C299.36 146.6 299.13 146.83 298.84 146.83C298.55 146.83 298.32 146.6 298.32 146.31C298.32 145.89 298 145.54 297.61 145.54H297.52V147.23L298.28 147.5Z",
      "M295.68 146.14C295.68 146.56 295.8 146.62 296.06 146.72L296.48 146.87V145.54H296.23C295.92 145.54 295.68 145.81 295.68 146.14Z",
    ] },
    recipients: { viewBox: "410 132 22 24", paths: [
      "M424.8 134.21C424.39 133.8 423.68 134.08 423.68 134.65V138.14C423.68 139.6 424.92 140.81 426.43 140.81C427.38 140.82 428.7 140.82 429.83 140.82C430.4 140.82 430.7 140.15 430.3 139.75C428.86 138.3 426.28 135.69 424.8 134.21Z",
      "M429.5 142.19H426.61C424.24 142.19 422.31 140.26 422.31 137.89V135C422.31 134.45 421.86 134 421.31 134H417.07C413.99 134 411.5 136 411.5 139.57V148.43C411.5 152 413.99 154 417.07 154H424.93C428.01 154 430.5 152 430.5 148.43V143.19C430.5 142.64 430.05 142.19 429.5 142.19ZM420.5 149.75H416.5C416.09 149.75 415.75 149.41 415.75 149C415.75 148.59 416.09 148.25 416.5 148.25H420.5C420.91 148.25 421.25 148.59 421.25 149C421.25 149.41 420.91 149.75 420.5 149.75ZM422.5 145.75H416.5C416.09 145.75 415.75 145.41 415.75 145C415.75 144.59 416.09 144.25 416.5 144.25H422.5C422.91 144.25 423.25 144.59 423.25 145C423.25 145.41 422.91 145.75 422.5 145.75Z",
    ] },
    rules: { viewBox: "534 132 22 24", paths: [
      "M553.359 144.73C552.989 144.73 552.679 144.45 552.639 144.08C552.399 141.88 551.219 139.9 549.399 138.64C549.069 138.41 548.989 137.96 549.219 137.63C549.449 137.3 549.899 137.22 550.229 137.45C552.399 138.96 553.799 141.32 554.089 143.93C554.129 144.33 553.839 144.69 553.439 144.73C553.409 144.73 553.389 144.73 553.359 144.73Z",
      "M536.739 144.78C536.719 144.78 536.689 144.78 536.669 144.78C536.269 144.74 535.979 144.38 536.019 143.98C536.289 141.37 537.669 139.01 539.819 137.49C540.139 137.26 540.599 137.34 540.829 137.66C541.059 137.99 540.979 138.44 540.659 138.67C538.859 139.95 537.689 141.93 537.469 144.12C537.429 144.5 537.109 144.78 536.739 144.78Z",
      "M548.991 153.1C547.761 153.69 546.441 153.99 545.061 153.99C543.621 153.99 542.251 153.67 540.971 153.02C540.611 152.85 540.471 152.41 540.651 152.05C540.821 151.69 541.261 151.55 541.621 151.72C542.251 152.04 542.921 152.26 543.601 152.39C544.521 152.57 545.461 152.58 546.381 152.42C547.061 152.3 547.731 152.09 548.351 151.79C548.721 151.62 549.161 151.76 549.321 152.13C549.501 152.49 549.361 152.93 548.991 153.1Z",
      "M545.05 134.01C543.5 134.01 542.23 135.27 542.23 136.83C542.23 138.39 543.49 139.65 545.05 139.65C546.61 139.65 547.87 138.39 547.87 136.83C547.87 135.27 546.61 134.01 545.05 134.01Z",
      "M538.05 145.87C536.5 145.87 535.23 147.13 535.23 148.69C535.23 150.25 536.49 151.51 538.05 151.51C539.61 151.51 540.87 150.25 540.87 148.69C540.87 147.13 539.6 145.87 538.05 145.87Z",
      "M551.951 145.87C550.401 145.87 549.131 147.13 549.131 148.69C549.131 150.25 550.391 151.51 551.951 151.51C553.511 151.51 554.771 150.25 554.771 148.69C554.771 147.13 553.511 145.87 551.951 145.87Z",
    ] },
  };
  const icon = icons[step];
  return <svg aria-hidden="true" viewBox={icon.viewBox} className="h-[17px] w-[17px]" fill={color}>{icon.paths.map((path, index) => <path key={index} d={path} />)}</svg>;
}

function ordinal(day: number) {
  const last = day % 10;
  const lastTwo = day % 100;
  const suffix = last === 1 && lastTwo !== 11 ? "st" : last === 2 && lastTwo !== 12 ? "nd" : last === 3 && lastTwo !== 13 ? "rd" : "th";
  return `${day}${suffix}`;
}

export default function SetupChecklistModal({ initialSetup, onClose, onStateChange }: Props) {
  const [setup, setSetup] = useState<SetupState>(initialSetup ?? { formData: {}, completedSteps: [], skippedSteps: [], currentStep: "income", status: "incomplete" });
  const [step, setStep] = useState<SetupStep>(initialSetup?.currentStep ?? "income");
  const [employer, setEmployer] = useState(initialSetup?.formData.income?.employer ?? "");
  const [salaryAmount, setSalaryAmount] = useState(initialSetup?.formData.income ? String(initialSetup.formData.income.salaryAmount) : "");
  const [payday, setPayday] = useState(initialSetup?.formData.income ? String(initialSetup.formData.income.payday) : "");
  const [walletName, setWalletName] = useState(initialSetup?.formData.wallet?.walletName ?? "");
  const [walletCategory, setWalletCategory] = useState(initialSetup?.formData.wallet?.category ?? "Emergency");
  const [budgetTargetAmount, setBudgetTargetAmount] = useState(initialSetup?.formData.wallet?.noTargetAmount ? "0" : initialSetup?.formData.wallet?.budgetTargetAmount == null ? "" : String(initialSetup.formData.wallet.budgetTargetAmount));
  const [noTargetAmount, setNoTargetAmount] = useState(initialSetup?.formData.wallet?.noTargetAmount ?? false);
  const [accentColor, setAccentColor] = useState(initialSetup?.formData.wallet?.accentColor ?? "Green");
  const [bankName, setBankName] = useState(initialSetup?.formData.recipient?.bankName ?? "");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState(initialSetup?.formData.recipient?.accountName ?? "");
  const [recipientCategory, setRecipientCategory] = useState(initialSetup?.formData.recipient?.category ?? "Emergency");
  const [narration, setNarration] = useState(initialSetup?.formData.recipient?.narration ?? "");
  const [ruleName, setRuleName] = useState(initialSetup?.formData.rules?.ruleName ?? "");
  const [priority, setPriority] = useState(String(initialSetup?.formData.rules?.priority ?? 10));
  const [destinationType, setDestinationType] = useState<"wallet" | "beneficiary">(initialSetup?.formData.rules?.destinationType ?? "wallet");
  const [destinationName, setDestinationName] = useState(initialSetup?.formData.rules?.destinationName ?? "");
  const [allocationMethod, setAllocationMethod] = useState<"fixed_amount" | "percentage">(initialSetup?.formData.rules?.allocationMethod ?? "fixed_amount");
  const [allocationValue, setAllocationValue] = useState(initialSetup?.formData.rules ? String(initialSetup.formData.rules.allocationValue) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [busy, onClose]);

  const stepIndex = SETUP_STEPS.indexOf(step);
  const existingRecipient = setup.formData.recipient;
  const hasSavedAccount = Boolean(existingRecipient?.accountName && existingRecipient.maskedAccountNumber && bankName === existingRecipient.bankName && recipientCategory === existingRecipient.category && accountNumber.length === 0);

  function updateSetup(next: SetupState) {
    setSetup(next);
    onStateChange(next);
    if (next.formData.recipient) setAccountName(next.formData.recipient.accountName);
  }

  function hydrate(next: SetupState) {
    const data = next.formData;
    if (data.income) {
      setEmployer(data.income.employer);
      setSalaryAmount(String(data.income.salaryAmount));
      setPayday(String(data.income.payday));
    }
    if (data.wallet) {
      setWalletName(data.wallet.walletName);
      setWalletCategory(data.wallet.category);
      setBudgetTargetAmount(data.wallet.noTargetAmount ? "0" : data.wallet.budgetTargetAmount == null ? "" : String(data.wallet.budgetTargetAmount));
      setNoTargetAmount(data.wallet.noTargetAmount);
      setAccentColor(data.wallet.accentColor);
    }
    if (data.recipient) {
      setBankName(data.recipient.bankName);
      setAccountNumber("");
      setAccountName(data.recipient.accountName);
      setRecipientCategory(data.recipient.category);
      setNarration(data.recipient.narration);
    }
    if (data.rules) {
      setRuleName(data.rules.ruleName);
      setPriority(String(data.rules.priority));
      setDestinationType(data.rules.destinationType);
      setDestinationName(data.rules.destinationName);
      setAllocationMethod(data.rules.allocationMethod);
      setAllocationValue(String(data.rules.allocationValue));
    }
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
      updateSetup(body.setup as SetupState);
      setStep(body.setup.currentStep);
      if (action === "open") hydrate(body.setup as SetupState);
      if (action === "finish") onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not save your setup progress.");
    } finally { setBusy(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === "income") {
      await save("save", step, { employer, salaryAmount: Number(salaryAmount), payday: Number(payday) });
    } else if (step === "wallets") {
      await save("save", step, { wallet: { walletName, category: walletCategory, budgetTargetAmount: Number(budgetTargetAmount), noTargetAmount, accentColor } });
    } else if (step === "recipients") {
      await save("save", step, { recipient: { bankName, accountNumber, category: recipientCategory, narration } });
    } else {
      await save("finish", step, { rules: { ruleName, priority: Number(priority), destinationType, destinationName, allocationMethod, allocationValue: Number(allocationValue) } });
    }
  }

  async function goBack() {
    if (stepIndex === 0) return;
    await save("open", SETUP_STEPS[stepIndex - 1]);
  }

  async function openStep(targetStep: SetupStep) {
    if (targetStep === step || (!setup.completedSteps.includes(targetStep) && !setup.skippedSteps.includes(targetStep))) return;
    await save("open", targetStep);
  }

  function changeDestinationType(value: "wallet" | "beneficiary") {
    setDestinationType(value);
    setDestinationName("");
  }

  const destinationOptions = destinationType === "wallet"
    ? setup.formData.wallet ? [setup.formData.wallet.walletName] : walletName ? [walletName] : []
    : setup.formData.recipient ? [setup.formData.recipient.accountName] : accountName ? [accountName] : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/55 px-3 py-5 backdrop-blur-[5px] sm:px-6" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="setup-title" className="relative my-auto w-full max-w-[520px] overflow-hidden rounded-[14px] border border-white/70 bg-white shadow-[0_24px_90px_rgba(0,0,0,.38)]">
        <div className="bg-[radial-gradient(ellipse_at_50%_-20%,#ffffff_0%,#f7f8f8_60%,#eceeef_100%)] px-5 pb-4 pt-5 sm:px-8 sm:pt-6">
          <button type="button" aria-label="Close checklist" onClick={onClose} className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-xl text-[#66717c] transition hover:bg-black/5" disabled={busy}>×</button>
          <div className="text-center">
            <h1 id="setup-title" className="text-lg font-semibold tracking-[-.02em] text-[#17202a]">Configure your Salary Partitions</h1>
            <p className="mt-1 text-xs text-[#6b7580]">Complete 4 steps to activate automated payroll distribution.</p>
          </div>
          <div className="relative mx-auto mt-5 grid max-w-[380px] grid-cols-4">
            <div className="absolute left-[12.5%] right-[12.5%] top-[15px] h-px bg-[#d9e2e8]" />
            <div className="absolute left-[12.5%] top-[15px] h-px bg-[#31a8f4] transition-all" style={{ width: `${(stepIndex / 3) * 75}%` }} />
            {SETUP_STEPS.map((item) => {
              const active = item === step;
              const complete = setup.completedSteps.includes(item);
              const canOpen = complete || setup.skippedSteps.includes(item);
              return <button key={item} type="button" onClick={() => void openStep(item)} disabled={!canOpen || busy || setup.status === "completed"} className={`relative z-10 flex flex-col items-center gap-1 text-center ${canOpen ? "cursor-pointer" : "cursor-default"}`}>
                <span className={`flex h-[32px] w-[32px] items-center justify-center rounded-[9px] border ${active ? "border-[#c4e8ff] bg-[#dff2ff]" : complete ? "border-[#d9ecf8] bg-[#e9f6ff]" : "border-[#e3e5e7] bg-white"}`}><StepIcon step={item} active={active} complete={complete} /></span>
                <span className={`text-[11px] font-medium ${active || complete ? "text-[#222b33]" : "text-[#777f86]"}`}>{stepsTopLabel[item]}</span>
                <span className="text-[9px] leading-none text-[#8b949c]">{SETUP_STEP_LABELS[item]}</span>
              </button>;
            })}
          </div>
        </div>

        {setup.status === "completed" ? (
          <div className="px-6 pb-6 pt-3 sm:px-8">
            <div className="rounded-xl border border-[#dcefe4] bg-[#f4fbf7] p-5 text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#e0f5e9] text-[#1e9c5c]"><StepIcon step="rules" active={false} complete /></span><h2 className="mt-3 text-base font-semibold text-[#1c2b24]">Setup Complete</h2><p className="mt-1 text-xs text-[#6c7a72]">Your demo preferences are saved. No money movement is performed.</p></div>
            <button type="button" onClick={onClose} className={`${mainButton} mt-5 w-full`}>Back to Dashboard</button>
          </div>
        ) : (
          <form onSubmit={submit} className="px-5 pb-5 sm:px-8 sm:pb-6">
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
                <h2 className="text-sm font-semibold text-[#151b20]">Create First Wallet</h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="block text-[11px] font-medium text-[#344054]">Wallet Name <span className="text-[#e04b55]">*</span><input className={fieldClass} required minLength={2} maxLength={80} value={walletName} onChange={(event) => setWalletName(event.target.value)} placeholder="e.g Children school fees" /></label>
                  <label className="block text-[11px] font-medium text-[#344054]">Select Category<select className={fieldClass} value={walletCategory} onChange={(event) => setWalletCategory(event.target.value)}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
                  <label className="block text-[11px] font-medium text-[#344054]">Budget Target Amount (₦)<input className={fieldClass} required={!noTargetAmount} disabled={noTargetAmount} type="number" step="any" value={budgetTargetAmount} onChange={(event) => setBudgetTargetAmount(event.target.value)} placeholder="e.g ₦1,500,000" /></label>
                  <label className="block text-[11px] font-medium text-[#344054]">Accent Color<div className="relative mt-1.5">
                    <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 z-10 h-5 w-5 -translate-y-1/2 rounded-full" style={{ backgroundColor: accentColors.find((color) => color.name === accentColor)?.value ?? accentColors[0].value }} />
                    <select className={`${fieldClass} appearance-none pl-10 pr-9`} value={accentColor} onChange={(event) => setAccentColor(event.target.value)}>{accentColors.map((color) => <option key={color.name} value={color.name}>{color.name}</option>)}</select>
                    <svg aria-hidden="true" viewBox="0 0 20 20" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m5 7.5 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </div></label>
                </div>
                  <label className="mt-2 flex items-center gap-2 text-[10px] text-[#344054]"><input type="checkbox" checked={noTargetAmount} onChange={(event) => { const checked = event.target.checked; setNoTargetAmount(checked); setBudgetTargetAmount(checked ? "0" : ""); }} className="h-3.5 w-3.5 accent-[#31a8f4]" />No Targeted Amount</label>
              </>}

              {step === "recipients" && <>
                <h2 className="text-sm font-semibold text-[#151b20]">Create First Recipient/Beneficiary</h2>
                <div className="mt-3 rounded-xl border border-[#edf0f2] p-3 sm:p-4">
                  <label className="block text-[11px] font-medium text-[#344054]">Bank Name <span className="text-[#e04b55]">*</span><select className={fieldClass} required value={bankName} onChange={(event) => { setBankName(event.target.value); setAccountName(""); }}><option value="" disabled>Select bank</option>{banks.map((bank) => <option key={bank}>{bank}</option>)}</select></label>
                  <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_.9fr]">
                    <label className="block text-[11px] font-medium text-[#344054]">Account Number (10 Digits)<input className={fieldClass} required={!(hasSavedAccount && !accountNumber)} inputMode="numeric" autoComplete="off" maxLength={10} value={accountNumber} onChange={(event) => { setAccountNumber(event.target.value.replace(/\D/g, "").slice(0, 10)); setAccountName(""); }} placeholder={hasSavedAccount ? `Account ending ${existingRecipient?.maskedAccountNumber.slice(-4)}` : "e.g 1234567898"} /></label>
                    <label className="block text-[11px] font-medium text-[#344054]">Select Category<select className={fieldClass} value={recipientCategory} onChange={(event) => { setRecipientCategory(event.target.value); setAccountName(""); }}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
                  </div>
                  {accountName && <p role="status" className="mt-1.5 flex items-center gap-1.5 text-[10px] text-[#0caa49]">{accountName}<span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#0caa49] text-white"><svg aria-hidden="true" viewBox="0 0 12 12" className="h-2.5 w-2.5"><path d="m2.5 6 2.2 2.2L9.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></span><span>Verified (demo)</span></p>}
                  {hasSavedAccount && !accountName && <p className="mt-1.5 text-[10px] text-[#647182]">Saved account ending {existingRecipient?.maskedAccountNumber.slice(-4)}</p>}
                  <label className="mt-3 block text-[11px] font-medium text-[#344054]">Payment Narration / Reference Note <span className="font-normal text-[#8b949c]">(optional)</span><input className={fieldClass} maxLength={100} value={narration} onChange={(event) => setNarration(event.target.value)} placeholder="e.g., payment for rent" /></label>
                  <p className="mt-2 text-[9px] leading-relaxed text-[#8b949c]">Account lookup is simulated. The full account number is not saved.</p>
                </div>
              </>}

              {step === "rules" && <>
                <h2 className="text-sm font-semibold text-[#151b20]">Create First Split Rule</h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_.9fr]">
                  <label className="block text-[11px] font-medium text-[#344054]">Rule Name <span className="text-[#e04b55">*</span><input className={fieldClass} required minLength={2} maxLength={80} value={ruleName} onChange={(event) => setRuleName(event.target.value)} placeholder="e.g Health Bills" /></label>
                  <label className="block text-[11px] font-medium text-[#344054]">Priority<select className={fieldClass} value={priority} onChange={(event) => setPriority(event.target.value)}>{Array.from({ length: 10 }, (_, index) => <option key={index + 1} value={(index + 1) * 10}>{(index + 1) * 10}</option>)}</select></label>
                </div>
                <fieldset className="mt-3"><legend className="mb-1.5 text-[11px] font-medium text-[#344054]">Destination Type <span className="text-[#e04b55">*</span></legend><div className="grid gap-2 sm:grid-cols-2">
                  {[{ value: "wallet" as const, title: "Move to Wallet", detail: "Internal budget, savings account" }, { value: "beneficiary" as const, title: "Send to Beneficiary", detail: "External bank payout" }].map((option) => <label key={option.value} className={`flex cursor-pointer items-center gap-2 rounded-xl border p-2.5 ${destinationType === option.value ? "border-[#20252a]" : "border-[#e4e8ed]"}`}><input type="radio" name="destinationType" checked={destinationType === option.value} onChange={() => changeDestinationType(option.value)} className="sr-only"/><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#f2f3f4] text-sm">{option.value === "wallet" ? "▣" : "♣"}</span><span className="min-w-0 flex-1"><span className="block text-[10px] font-medium text-[#29313a]">{option.title}</span><span className="block truncate text-[9px] text-[#8b949c]">{option.detail}</span></span><span className={`h-4 w-4 rounded-full border ${destinationType === option.value ? "border-[#111] bg-[#111] shadow-[inset_0_0_0_3px_white]" : "border-[#dce1e6]"}`} /></label>)}
                </div></fieldset>
                <label className="mt-3 block text-[11px] font-medium text-[#344054]">Select {destinationType === "wallet" ? "Wallet" : "Beneficiary"} <span className="text-[#e04b55">*</span><select required className={fieldClass} value={destinationName} onChange={(event) => setDestinationName(event.target.value)}><option value="" disabled>Select destination</option>{destinationOptions.map((name) => <option key={name}>{name}</option>)}</select></label>
                <div className="mt-3"><p className="text-[11px] font-medium text-[#344054]">Allocation Method &amp; Value <span className="text-[#e04b55">*</span></p><div className="mt-1.5 inline-flex rounded-lg bg-[#f1f2f3] p-1"><button type="button" onClick={() => setAllocationMethod("fixed_amount")} className={`rounded-md px-3 py-1.5 text-[10px] ${allocationMethod === "fixed_amount" ? "bg-white font-medium text-[#344054] shadow-sm" : "text-[#929ba4]"}`}>Fix Amount (₦)</button><button type="button" onClick={() => { setAllocationMethod("percentage"); if (allocationValue !== "") { const number = Number(allocationValue); if (Number.isFinite(number)) setAllocationValue(String(Math.min(100, Math.max(0, number)))); } }} className={`rounded-md px-3 py-1.5 text-[10px] ${allocationMethod === "percentage" ? "bg-white font-medium text-[#344054] shadow-sm" : "text-[#929ba4]"}`}>Percentage (%)</button></div><input className={fieldClass} required type="number" step="any" min={allocationMethod === "percentage" ? 0 : undefined} max={allocationMethod === "percentage" ? 100 : undefined} value={allocationValue} onChange={(event) => { const value = event.target.value; if (allocationMethod === "percentage" && value !== "") { const number = Number(value); if (Number.isFinite(number) && number > 100) { setAllocationValue("100"); return; } if (Number.isFinite(number) && number < 0) { setAllocationValue("0"); return; } } setAllocationValue(value); }} placeholder={allocationMethod === "fixed_amount" ? "e.g ₦30,000" : "e.g 10%"} /></div>
              </>}
            </div>

            {error && <p role="alert" className="mt-3 text-xs text-[#b43e45]">{error}</p>}
            <div className="mt-5 flex items-center gap-2 border-t border-[#edf0f2] pt-4">
              {stepIndex > 0 ? <button type="button" onClick={() => void goBack()} disabled={busy} className="h-11 flex-1 rounded-lg border border-[#dce2e9] bg-white text-xs text-[#495563] transition-colors hover:bg-[#f8fafb] disabled:opacity-50">Go Back</button> : <button type="button" onClick={() => void save("skip", step)} disabled={busy} className="h-11 flex-1 rounded-lg border border-[#dce2e9] bg-white text-xs text-[#495563] transition-colors hover:bg-[#f8fafb] disabled:opacity-50">Skip</button>}
              <button type="submit" disabled={busy} className={`${mainButton} flex-1`}>{busy ? "Saving..." : step === "income" || step === "wallets" ? "Next" : step === "recipients" ? "Create Split Rule" : "Complete Setup & Launch Dashboard"}</button>
            </div>
            <p className="mt-3 text-center text-[9px] text-[#98a1a8]">Your progress saves as you go.</p>
          </form>
        )}
      </section>
    </div>
  );
}
