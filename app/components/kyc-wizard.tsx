"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { KYC_COUNTRIES, type MockIdType } from "@/lib/kyc-config";

type Step = "profile" | "identity" | "liveness";
type Onboarding = {
  countryCode: string | null;
  phoneE164: string | null;
  profileStatus: "not_started" | "completed" | "skipped";
  identityStatus: "not_started" | "mock_passed" | "skipped";
  identityType: string | null;
  livenessStatus: "not_started" | "in_progress" | "passed" | "failed" | "skipped" | "incomplete";
  currentStep: Step;
  status: "incomplete" | "in_progress" | "failed" | "completed";
};

const inputClass = "mt-1.5 h-11 w-full rounded-lg border border-[#dbe1e8] bg-white px-3 text-sm text-[#526071] outline-none placeholder:text-[#9aa5b2] focus:border-[#35a8f5] focus:ring-2 focus:ring-[#35a8f5]/15";
const primaryButton = "inline-flex h-11 w-full items-center justify-center rounded-lg bg-[#31a8f4] px-5 text-sm font-medium text-white transition-colors hover:bg-[#1597e8] disabled:cursor-not-allowed disabled:opacity-50";

function BrandMark() {
  return <svg aria-hidden="true" viewBox="0 0 30 30" className="h-5 w-5 fill-[#31a8f4]"><path d="M4.2 10.3 10.3 4h11.5L7.5 18.3H4.2zM25.8 19.7 19.7 26H8.2l14.3-14.3h3.3z" /></svg>;
}

function DocumentIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 96 112" className="h-[112px] w-24 drop-shadow-sm">
      <path d="M22 8h40l18 18v76H22z" fill="#f6fbff" stroke="#d7e5ee" strokeWidth="4" />
      <path d="M62 8v20h18" fill="#e4eff6" />
      <circle cx="49" cy="42" r="10" fill="#929ca3" />
      <path d="M31 66c2-9 9-14 18-14s16 5 18 14H31ZM31 75h36M31 85h36M31 95h36" fill="#858f96" stroke="#858f96" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

function CheckIcon({ className = "" }: { className?: string }) {
  return <svg aria-hidden="true" viewBox="0 0 20 20" className={className}><path d="m4.5 10.2 3.6 3.6 7.5-7.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function BellIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function SearchIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" strokeLinecap="round" /></svg>;
}

function StatusDot({ done, active }: { done: boolean; active: boolean }) {
  return (
    <span className={`flex h-6 w-6 items-center justify-center rounded-full border ${done ? "border-black bg-black text-white" : active ? "border-[#31a8f4] bg-[#31a8f4] text-white" : "border-[#9aa6ac] bg-transparent text-[#9aa6ac]"}`}>
      {done ? <CheckIcon className="h-4 w-4" /> : active ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : <CheckIcon className="h-3.5 w-3.5" />}
    </span>
  );
}

async function readJson(response: Response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "We could not complete that step.");
  return body;
}

export default function KycWizard() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("profile");
  const [onboarding, setOnboarding] = useState<Onboarding | null>(null);
  const [firstName, setFirstName] = useState("Paul");
  const [countryCode, setCountryCode] = useState("NG");
  const [verificationRegion, setVerificationRegion] = useState<"nigeria" | "international">("nigeria");
  const [phoneLocal, setPhoneLocal] = useState("");
  const [idType, setIdType] = useState<MockIdType>("bvn");
  const [idNumber, setIdNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [approvedOpen, setApprovedOpen] = useState(false);

  const loadState = useCallback(async () => {
    try {
      const response = await fetch("/api/kyc/state", { cache: "no-store" });
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      const result = await readJson(response);
      setFirstName(result.user?.firstName || "Paul");
      const saved: Onboarding | null = result.onboarding;
      setOnboarding(saved);
      if (saved) {
        setStep(saved.currentStep);
        if (saved.countryCode) {
          setCountryCode(saved.countryCode);
          setVerificationRegion(saved.countryCode === "NG" ? "nigeria" : "international");
        }
        if (saved.phoneE164) {
          const selectedCountry = KYC_COUNTRIES.find((country) => country.code === saved.countryCode);
          setPhoneLocal(selectedCountry && saved.phoneE164.startsWith(selectedCountry.dialCode)
            ? saved.phoneE164.slice(selectedCountry.dialCode.length).replace(/^0/, "")
            : saved.phoneE164);
        }
        if (saved.identityType) {
          setIdType(saved.identityType as MockIdType);
          setVerificationRegion(saved.identityType === "bvn" || saved.identityType === "nin" ? "nigeria" : "international");
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not load your KYC progress.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => { void loadState(); }, [loadState]);

  async function postJson(path: string, data: Record<string, unknown> = {}) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    return readJson(response);
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const country = KYC_COUNTRIES.find((item) => item.code === countryCode);
    const digits = phoneLocal.replace(/\D/g, "").replace(/^0/, "");
    if (!country || digits.length < 7 || digits.length > 14) {
      setError("Enter a valid mobile number.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      await postJson("/api/kyc/profile", { countryCode, phoneE164: `${country.dialCode}${digits}` });
      await loadState();
      setStep("identity");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not save your profile.");
    } finally { setBusy(false); }
  }

  async function verifyMockIdentity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      await postJson("/api/kyc/identity", { idType, idNumber });
      setIdNumber("");
      await loadState();
      setStep("liveness");
      setNotice("Demo identity check passed. Your ID number was not stored.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The demo identity check could not be completed.");
    } finally { setBusy(false); }
  }

  async function skipStep() {
    setBusy(true); setError(""); setNotice("");
    try {
      await postJson("/api/kyc/skip", { step });
      if (step === "profile") setStep("identity");
      if (step === "identity") setStep("liveness");
      if (step === "liveness") setNotice("Liveness was skipped. Your KYC remains incomplete until you finish it.");
      await loadState();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not skip this step.");
    } finally { setBusy(false); }
  }

  async function previousStep() {
    setError(""); setNotice("");
    if (step === "identity") setStep("profile");
    else if (step === "liveness") setStep(onboarding?.profileStatus === "skipped" ? "profile" : "identity");
  }

  async function finalizeMockLiveness() {
    const result = await postJson("/api/kyc/liveness/complete");
    await loadState();
    if (result.status === "passed") {
      const refreshed = await fetch("/api/kyc/state", { cache: "no-store" }).then(readJson);
      if (refreshed.onboarding?.status === "completed") {
        setNotice("");
        setApprovedOpen(true);
      } else {
        setNotice("Liveness passed. Complete the skipped steps to finish KYC.");
      }
    } else if (result.status === "failed") {
      setError("The check did not pass. Review your details and try again.");
    } else {
      setNotice("The check is incomplete. You can continue it or start again later.");
    }
  }

  async function checkLivenessResult() {
    setBusy(true); setError(""); setNotice("Reviewing your profile and completing the mock liveness check...");
    try {
      await new Promise((resolve) => setTimeout(resolve, 1400));
      await finalizeMockLiveness();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not complete the liveness check.");
    } finally { setBusy(false); }
  }

  async function abandonLiveness() {
    setBusy(true); setError("");
    try {
      await postJson("/api/kyc/liveness/abandon");
      await loadState();
      setNotice("Your check was paused. Your KYC remains incomplete until you finish it.");
    } catch {
      setError("We could not save the paused check. Please try again.");
    } finally { setBusy(false); }
  }

  async function startLiveness() {
    setBusy(true); setError(""); setNotice("Preparing your secure demo check...");
    try {
      await postJson("/api/kyc/liveness/start");
      await loadState();
      setNotice("Checking your details. This usually takes a few seconds...");
      await new Promise((resolve) => setTimeout(resolve, 1400));
      await finalizeMockLiveness();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not start the liveness check.");
    } finally { setBusy(false); }
  }

  const selectedCountry = KYC_COUNTRIES.find((country) => country.code === countryCode) ?? KYC_COUNTRIES[0];
  const steps: { id: Step; title: string }[] = [
    { id: "profile", title: "Profile Basics" },
    { id: "identity", title: "Identity Verification" },
    { id: "liveness", title: "Biometrics Liveness" },
  ];
  const stepIndex = steps.findIndex((item) => item.id === step);
  const profileDone = onboarding?.profileStatus === "completed";
  const identityDone = onboarding?.identityStatus === "mock_passed";
  const livenessDone = onboarding?.livenessStatus === "passed";

  return (
    <main className="min-h-svh bg-[#fbfdff] text-[#111820]">
      <header className="flex h-[70px] items-center justify-between border-b border-[#e8edf1] bg-white px-5 sm:px-8">
        <a href="/" className="flex items-center gap-2 text-xs font-medium text-[#151b20]"><BrandMark />Paysplit</a>
        <nav aria-label="Product navigation" className="hidden h-full items-center gap-7 text-xs text-[#27313a] sm:flex">
          <a href="#dashboard" className="relative flex h-full items-center after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-[#32a8f4]">Dashboard</a>
          <span>Transactions</span><span>My Wallet</span><span>Split Rules</span>
        </nav>
        <div className="flex items-center gap-2 text-xs">
          <button type="button" aria-label="Notifications" className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e4e8ec] text-[#56616b] hover:bg-[#f6f9fb]"><BellIcon /></button>
          <button type="button" aria-label="Search" className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e4e8ec] text-[#56616b] hover:bg-[#f6f9fb]"><SearchIcon /></button>
          <span className="rounded-lg border border-[#e4e8ec] px-3 py-2 text-[#35414b]">{firstName}</span>
        </div>
      </header>

      <div className="mx-auto max-w-[1440px] px-4 pb-7 sm:px-8">
        <div className="pb-4 pt-4">
          <h1 className="text-xl font-medium">Complete KYC</h1>
          <p className="mt-1 text-xs text-[#8793a1]"><a href="/" className="text-[#31a8f4]">Dashboard</a><span className="mx-2">/</span>Onboarding</p>
        </div>

        {loading ? (
          <div className="flex min-h-[460px] items-center justify-center rounded-3xl border border-[#e3e8ed] bg-white text-sm text-[#71808c]">Loading your onboarding progress...</div>
        ) : error && !onboarding && step === "profile" ? (
          <div className="rounded-3xl border border-[#e3e8ed] bg-white p-8 text-center">
            <p className="text-sm text-[#b43e45]">{error}</p>
            <button type="button" onClick={() => { setError(""); setLoading(true); void loadState(); }} className="mt-4 text-sm text-[#168ed4] hover:underline">Try again</button>
          </div>
        ) : (
          <div className="grid min-h-[calc(100svh-175px)] gap-3 rounded-[24px] border border-[#e5e9ed] bg-white p-2.5 lg:grid-cols-[minmax(280px,0.36fr)_minmax(0,0.64fr)]">
            <aside className="flex flex-col items-center rounded-[20px] bg-gradient-to-b from-[#e8f5ff] to-[#f9fdff] px-5 py-6 text-center sm:px-8 sm:py-7">
              <DocumentIcon />
              <div className="mt-5 flex w-full max-w-[300px] flex-col items-center gap-5">
                {steps.map((item, index) => {
                  const done = item.id === "profile" ? profileDone : item.id === "identity" ? identityDone : livenessDone;
                  const active = item.id === step;
                  return (
                    <div key={item.id} className={`flex flex-col items-center gap-1.5 text-sm ${active ? "text-[#31a8f4]" : done ? "text-[#7c858d]" : "text-[#9aa3a9]"}`}>
                      <StatusDot done={Boolean(done)} active={active} />
                      <span>{item.title}</span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-8 max-w-[280px] text-xs leading-relaxed text-[#222b32]">We'll use this number for verification and messages about your account.</p>
              <div className="mt-auto pt-8 text-[11px] text-[#87919a]">Progress saves automatically to your account</div>
            </aside>

            <section className="rounded-[20px] border border-[#eceff1] bg-[#fafafa] p-1.5 sm:p-2">
              <div className="flex min-h-[460px] flex-col rounded-[18px] border border-[#e6e9ec] bg-white p-4 sm:p-7 lg:min-h-full lg:p-10">
                <div className="mb-7 flex items-center justify-between text-xs">
                  <button type="button" onClick={previousStep} disabled={stepIndex <= 0 || busy} className="inline-flex items-center gap-2 text-[#49535c] hover:text-[#111820] disabled:invisible"><span aria-hidden="true">‹</span> Previous</button>
                  <button type="button" onClick={skipStep} disabled={busy || (step === "liveness" && livenessDone)} className="inline-flex items-center gap-1 text-[#31a8f4] hover:text-[#168ed4] disabled:opacity-40">Skip step<span aria-hidden="true">›</span></button>
                </div>

                {step === "profile" && (
                  <form onSubmit={saveProfile} className="flex flex-1 flex-col">
                    <h2 className="text-xl font-medium">Profile Basics</h2>
                    <p className="mt-1 text-xs text-[#667487] sm:text-sm">Select your operating region and default currency for salary processing.</p>
                    <div className="mt-7 max-w-[700px] space-y-3">
                      <label className="block text-xs font-medium text-[#293542]">Country
                      <select className={inputClass} value={countryCode} onChange={(event) => { const selected = event.target.value; setCountryCode(selected); setVerificationRegion(selected === "NG" ? "nigeria" : "international"); setIdType(selected === "NG" ? "bvn" : "passport"); }}>
                          {KYC_COUNTRIES.map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}
                        </select>
                      </label>
                      <label className="block text-xs font-medium text-[#293542]">Mobile Phone Number
                        <span className="mt-1.5 flex h-11 overflow-hidden rounded-lg border border-[#dbe1e8] focus-within:border-[#35a8f5] focus-within:ring-2 focus-within:ring-[#35a8f5]/15">
                          <span className="flex min-w-[76px] items-center justify-center border-r border-[#dbe1e8] text-xs text-[#607080]">{selectedCountry.dialCode}<span className="ml-2">⌄</span></span>
                          <input className="min-w-0 flex-1 px-3 text-sm text-[#526071] outline-none placeholder:text-[#9aa5b2]" type="tel" autoComplete="tel-national" required value={phoneLocal} onChange={(event) => setPhoneLocal(event.target.value)} placeholder="803 456 7890" />
                        </span>
                      </label>
                    </div>
                    {error && <p role="alert" className="mt-4 text-sm text-[#bc4448]">{error}</p>}
                    {notice && <p role="status" className="mt-4 text-xs text-[#617184]">{notice}</p>}
                    <button disabled={busy} className={`${primaryButton} mt-auto max-w-[700px] pt-0 lg:mt-auto lg:translate-y-2`}>{busy ? "Saving..." : "Continue"}</button>
                  </form>
                )}

                {step === "identity" && (
                  <form onSubmit={verifyMockIdentity} className="flex flex-1 flex-col">
                    <h2 className="text-xl font-medium">Select Verification Region</h2>
                    <p className="mt-1 text-xs text-[#667487] sm:text-sm">Provide government identification credentials corresponding to your country.</p>
                    <div className="mt-6 grid max-w-[700px] gap-2 sm:grid-cols-2">
                      <button type="button" onClick={() => { setVerificationRegion("nigeria"); setIdType("bvn"); setIdNumber(""); }} className={`rounded-xl border p-3 text-left transition-colors ${verificationRegion === "nigeria" ? "border-[#111820]" : "border-[#e1e5e9]"}`}>
                        <span className="block text-xs font-medium">{countryCode === "NG" ? "Nigeria Identity" : "National Identity"}</span><span className="mt-1 block text-[11px] text-[#929ba4]">BVN + NIN</span>
                      </button>
                      <button type="button" onClick={() => { setVerificationRegion("international"); setIdType("passport"); setIdNumber(""); }} className={`rounded-xl border p-3 text-left transition-colors ${verificationRegion === "international" ? "border-[#111820]" : "border-[#e1e5e9]"}`}>
                        <span className="block text-xs font-medium">International ID</span><span className="mt-1 block text-[11px] text-[#929ba4]">Passport / Driver's License</span>
                      </button>
                    </div>
                    <div className="mt-5 max-w-[700px]">
                      <p className="text-xs font-medium text-[#293542]">Select Identity Verification Method <span className="text-[#e05a62]">*</span></p>
                      <div className="mt-2 inline-flex flex-wrap rounded-lg bg-[#f4f5f6] p-1">
                        {(verificationRegion === "nigeria" ? ["bvn", "nin"] as MockIdType[] : ["passport", "drivers_license"] as MockIdType[]).map((type) => (
                          <button key={type} type="button" onClick={() => { setIdType(type as MockIdType); setIdNumber(""); }} className={`rounded-md px-3 py-2 text-[11px] transition-colors ${idType === type ? "bg-white text-[#34404b] shadow-sm" : "text-[#98a1a9] hover:text-[#34404b]"}`}>
                            {type === "bvn" ? "Bank Verification Number (BVN)" : type === "nin" ? "National ID (NIN)" : type === "passport" ? "Passport" : "Driver's License"}
                          </button>
                        ))}
                      </div>
                      <input className={inputClass} type="text" autoComplete="off" value={idNumber} onChange={(event) => setIdNumber(event.target.value)} placeholder={idType === "bvn" ? "e.g., 22234918239" : idType === "nin" ? "Enter your 11-digit NIN" : "Enter your document number"} />
                      <p className="mt-2 text-[11px] leading-relaxed text-[#74808e]">{idType === "bvn" ? "Dial *565# on your registered mobile number to check your BVN." : "Enter the number shown on your identity document."} Demo only: the number is checked for format, then discarded. It is not stored.</p>
                    </div>
                    {error && <p role="alert" className="mt-4 text-sm text-[#bc4448]">{error}</p>}
                    {notice && <p role="status" className="mt-4 text-xs text-[#328456]">{notice}</p>}
                    <button disabled={busy || !idNumber.trim()} className={`${primaryButton} mt-auto max-w-[700px] lg:translate-y-2`}>{busy ? "Verifying..." : `Verify ${idType === "bvn" ? "BVN" : idType === "nin" ? "NIN" : idType === "passport" ? "Passport" : "ID"}`}</button>
                  </form>
                )}

                {step === "liveness" && (
                  <div className="flex flex-1 flex-col">
                    <h2 className="text-xl font-medium">Biometric Liveness Verification</h2>
                    <p className="mt-1 text-xs text-[#667487] sm:text-sm">The demo simulates a liveness check and completes automatically.</p>
                    <div className="relative mt-6 flex min-h-[250px] flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl bg-[radial-gradient(ellipse_at_50%_45%,#ffffff_0%,#f1f2f2_60%,#e7e9e9_100%)] sm:min-h-[320px]">
                      <div className={`flex h-36 w-36 items-center justify-center rounded-full border-[3px] ${livenessDone ? "border-[#16a05a]" : "border-dashed border-[#31a8f4]"} bg-white/80`}>
                        {livenessDone ? <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#179b59] text-white"><CheckIcon className="h-9 w-9" /></span> : <svg aria-hidden="true" viewBox="0 0 80 80" className="h-20 w-20" fill="none" stroke="#31a8f4" strokeWidth="2"><circle cx="40" cy="27" r="12" /><path d="M17 67c2-13 10-21 23-21s21 8 23 21" strokeLinecap="round" /><path d="M9 13v12M9 13h12M71 13v12M71 13H59M9 67V55m0 12h12m50 0V55m0 12H59" strokeLinecap="round" /></svg>}
                      </div>
                      <p className="text-xs text-[#77838f]">{busy ? "Reviewing your details…" : livenessDone ? "Liveness check passed" : "Demo liveness check"}</p>
                      <p className="max-w-[300px] text-center text-[11px] leading-relaxed text-[#929ba4]">This simulation does not access your camera or collect biometric data.</p>
                    </div>
                    {error && <p role="alert" className="mt-3 text-sm text-[#bc4448]">{error}</p>}
                    {notice && <p role="status" className="mt-3 text-center text-xs text-[#617184]">{notice}</p>}
                    {onboarding?.livenessStatus === "failed" && <p className="mt-3 text-center text-sm text-[#bc4448]">The liveness check did not pass. Review your details and retry.</p>}
                    {livenessDone && onboarding?.status !== "completed" && <p className="mt-3 text-center text-sm text-[#617184]">Liveness passed. Complete the skipped steps to finish onboarding.</p>}
                    <p className="my-2 text-center text-[11px] text-[#262d34]">Mock KYC mode · No camera required</p>
                    {livenessDone && onboarding?.status === "completed" ? (
                      <button type="button" onClick={() => setApprovedOpen(true)} className={`${primaryButton} max-w-[700px]`}>View approval</button>
                    ) : livenessDone ? (
                      <button type="button" onClick={previousStep} className={`${primaryButton} max-w-[700px]`}>Complete skipped steps</button>
                    ) : (
                      <button type="button" disabled={busy} onClick={onboarding?.livenessStatus === "in_progress" ? checkLivenessResult : startLiveness} className={`${primaryButton} max-w-[700px]`}>
                        {busy ? "Checking..." : onboarding?.livenessStatus === "in_progress" ? "Continue check" : "Take shot"}
                      </button>
                    )}
                    {!busy && onboarding?.livenessStatus === "in_progress" && <button type="button" onClick={abandonLiveness} className="mx-auto mt-3 text-xs text-[#77838f] transition-colors hover:text-[#293542]">Pause and finish later</button>}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>

      {approvedOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-6 backdrop-blur-[3px]">
          <section role="dialog" aria-modal="true" aria-labelledby="kyc-approved-title" className="w-full max-w-[400px] overflow-hidden rounded-[14px] bg-white text-center shadow-[0_24px_80px_rgba(0,0,0,.3)]">
            <div className="flex h-[190px] items-center justify-center bg-[repeating-conic-gradient(from_0deg_at_50%_50%,#ffffff_0deg_18deg,#f7f8fa_18deg_36deg)]">
              <span className="flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-b from-[#0c1b28] via-[#145b80] to-[#31a8f4] text-white shadow-lg"><CheckIcon className="h-14 w-14" /></span>
            </div>
            <div className="px-6 pb-2 pt-5">
              <h2 id="kyc-approved-title" className="text-lg font-medium">Identity Approved</h2>
              <p className="mx-auto mt-1.5 max-w-[320px] text-xs leading-relaxed text-[#7d858c]">Your profile, demo identity, and simulated liveness checks are complete.</p>
            </div>
            <div className="p-5">
              <button type="button" onClick={() => router.push("/dashboard?setup=1")} className={primaryButton}>Continue to Setup Checklist</button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
