"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ClipboardEvent, type KeyboardEvent } from "react";

type Step = "login" | "register" | "verify" | "success";

function Mark({ dark = false }: { dark?: boolean }) {
  return (
    <svg viewBox="0 0 30 30" aria-hidden="true" className={`h-6 w-6 ${dark ? "fill-[#111]" : "fill-[#33A7F5]"}`}>
      <path d="M4.2 10.3 10.3 4h11.5L7.5 18.3H4.2zM25.8 19.7 19.7 26H8.2l14.3-14.3h3.3z" />
    </svg>
  );
}

function Arrow() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1">
      <path d="M3 10h13m-5-5 5 5-5 5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
    </svg>
  );
}

function AppleIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6 fill-white"><path d="M16.7 12.8c0-2 1.6-3 1.7-3.1a3.8 3.8 0 0 0-3-1.6c-1.3-.1-2.5.8-3.1.8s-1.6-.8-2.7-.8a4 4 0 0 0-3.4 2.1c-1.5 2.6-.4 6.5 1.1 8.6.7 1 1.5 2.1 2.5 2.1s1.4-.7 2.7-.7 1.7.7 2.8.7 1.8-1 2.5-2a9.6 9.6 0 0 0 1.2-2.5 3.6 3.6 0 0 1-2.3-3.6ZM14.6 6.7a3.8 3.8 0 0 0 .9-2.7 3.9 3.9 0 0 0-2.5 1.3 3.6 3.6 0 0 0-.9 2.6 3.2 3.2 0 0 0 2.5-1.2Z" /></svg>;
}

function PlayIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6 fill-white"><path d="M4.8 3.8c-.4.3-.6.8-.6 1.5v13.4c0 .7.2 1.2.6 1.5l8-8.2-8-8.2ZM14 13l-2 2 5 3 2.8-1.6c.8-.5.8-1.3 0-1.8L14 11.7l-2-2 2 3.3ZM4.8 3.8 14 13l2.9-2.9-9-5.2c-1.1-.6-2.3-.8-3.1-1.1ZM4.8 20.2 14 11l2.9 2.9-9 5.2c-1.1.6-2.3.8-3.1 1.1Z" /></svg>;
}

const fieldClass = "mt-1.5 h-11 w-full rounded-lg border border-[#e1e5e9] bg-white px-3.5 text-sm text-[#17212b] outline-none placeholder:text-[#9aa4ae] focus:border-[#33A7F5] focus:ring-2 focus:ring-[#33A7F5]/15";

function StoreBadge({ children, name, onClick }: { children: React.ReactNode; name: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`Get started on ${name}`} className="group inline-flex min-h-11 items-center gap-2 rounded-full bg-[#111] px-4 text-left text-white transition duration-200 hover:bg-[#202326] hover:ring-1 hover:ring-[#33A7F5]/60 hover:shadow-[0_0_18px_rgba(51,167,245,0.16)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#33A7F5]">
      {children}<span className="flex flex-col leading-tight"><span className="text-[10px] text-white/65">Download on the</span><span className="text-sm">{name}</span></span>
    </button>
  );
}

export default function LandingPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [firstName, setFirstName] = useState("");
  const [user, setUser] = useState<{ firstName: string; lastName: string; email: string } | null>(null);
  const codeRefs = useRef<Array<HTMLInputElement | null>>([]);

  const closeModal = useCallback(() => {
    setStep(null);
    setBusy(false);
    setError("");
    setMessage("");
    setCode("");
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/auth/me", { cache: "no-store", signal: controller.signal })
      .then((response) => response.json())
      .then((result) => { if (result.user) setUser(result.user); })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!step) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !busy) closeModal();
    };
    document.addEventListener("keydown", onKeyDown);
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = oldOverflow;
    };
  }, [step, busy, closeModal]);

  function openModal(next: Step) {
    setError("");
    setMessage("");
    setStep(next);
  }

  async function post(path: string, data: Record<string, string>) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "Something went wrong. Please try again.");
    return payload;
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const enteredEmail = String(form.get("email") || "").trim().toLowerCase();
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await post("/api/auth/login", { email: enteredEmail, password: String(form.get("password") || "") });
      setEmail(enteredEmail); setFirstName(result.user.firstName); setUser(result.user); setStep("success");
    } catch (cause) {
      if (cause instanceof Error && cause.message === "Verify your email to sign in.") {
        setEmail(enteredEmail); setCode(""); setMessage("Please check your email for the 6-digit code."); setStep("verify");
      } else setError(cause instanceof Error ? cause.message : "We could not sign you in.");
    } finally { setBusy(false); }
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const enteredEmail = String(form.get("email") || "").trim().toLowerCase();
    const enteredFirstName = String(form.get("firstName") || "").trim();
    if (form.get("password") !== form.get("confirmPassword")) {
      setError("Your passwords do not match."); return;
    }
    setBusy(true); setError(""); setMessage("");
    try {
      await post("/api/auth/register", {
        firstName: enteredFirstName,
        lastName: String(form.get("lastName") || "").trim(),
        email: enteredEmail,
        password: String(form.get("password") || ""),
      });
      setEmail(enteredEmail); setFirstName(enteredFirstName); setCode("");
      setMessage("We sent a 6-digit code to your email."); setStep("verify");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not create your account.");
    } finally { setBusy(false); }
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) { setError("Enter all 6 digits in your code."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await post("/api/auth/verify-email", { email, code });
      setFirstName(result.user.firstName); setUser(result.user); setStep("success");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not verify your email.");
    } finally { setBusy(false); }
  }

  async function resendCode() {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await post("/api/auth/resend-verification", { email });
      setMessage(result.message || "If your account needs verification, a new code is on its way.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not send another code.");
    } finally { setBusy(false); }
  }

  async function handleLogout() {
    setBusy(true);
    try {
      await post("/api/auth/logout", {});
      setUser(null);
      closeModal();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not sign you out.");
      setStep("login");
    } finally {
      setBusy(false);
    }
  }

  function updateCode(index: number, value: string) {
    const digit = value.replace(/\D/g, "").slice(-1);
    const next = code.padEnd(6, " ").split("");
    next[index] = digit || " ";
    setCode(next.some((character) => character !== " ") ? next.join("") : "");
    if (digit && index < 5) codeRefs.current[index + 1]?.focus();
  }

  function pasteCode(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    setCode(pasted.padEnd(6, " "));
    codeRefs.current[Math.min(pasted.length, 5)]?.focus();
  }

  function codeKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace" && (!code[index] || code[index] === " ") && index > 0) codeRefs.current[index - 1]?.focus();
    if (event.key === "ArrowLeft" && index > 0) codeRefs.current[index - 1]?.focus();
    if (event.key === "ArrowRight" && index < 5) codeRefs.current[index + 1]?.focus();
  }

  return (
    <main className="relative min-h-svh overflow-hidden bg-[#07090b] text-[#FAF9F6]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_18%_90%,rgba(4,74,108,0.58),transparent_48%),radial-gradient(ellipse_at_61%_55%,rgba(8,43,59,0.28),transparent_44%),linear-gradient(110deg,#050708_0%,#080b0d_58%,#111_100%)]" />

      <header className="relative z-20 mx-auto flex h-[84px] w-full items-center justify-between px-6 sm:px-10 lg:px-[4.8vw]">
        <a href="#top" aria-label="PaySplit home" className="flex items-center gap-2 text-sm font-medium text-white transition-opacity hover:opacity-75"><Mark />Paysplit</a>
        <nav aria-label="Main navigation" className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-8 text-sm text-white/90 md:flex lg:gap-11">
          <a href="#about" className="transition-colors hover:text-[#33A7F5]">About PaySplit</a>
          <a href="#blog" className="transition-colors hover:text-[#33A7F5]">Blog</a>
          <a href="#contact" className="transition-colors hover:text-[#33A7F5]">Contact</a>
        </nav>
        <div className="flex items-center gap-5 text-sm">
          {user ? (
            <>
              <span className="hidden text-white/80 sm:inline">Hi, {user.firstName}</span>
              <button type="button" onClick={handleLogout} disabled={busy} className="group inline-flex items-center text-white/90 transition-colors hover:text-[#33A7F5] disabled:opacity-50">Log out<Arrow /></button>
            </>
          ) : (
            <button type="button" onClick={() => openModal("login")} className="group hidden items-center text-white/90 transition-colors hover:text-[#33A7F5] sm:inline-flex">Login<Arrow /></button>
          )}
          <button type="button" onClick={() => openModal("register")} className="group inline-flex min-h-11 items-center rounded-xl bg-[#33A7F5] px-4 text-sm text-white transition duration-200 hover:bg-[#1595e8] hover:shadow-[0_6px_24px_rgba(51,167,245,0.28)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Get Started<Arrow /></button>
        </div>
      </header>

      <section id="top" className="relative h-[calc(100svh-84px)] min-h-[620px]">
        <div className="absolute inset-x-0 top-[21%] z-10 px-6 sm:px-10 lg:px-[3.9vw]">
          <div className="max-w-[610px]">
            <h1 className="text-[clamp(2.75rem,4.45vw,4rem)] font-normal leading-[0.96] tracking-[-0.045em] text-white">We automate<br />salary partitions<br />that ignite<br />financial clarity.</h1>
            <div className="mt-6 flex flex-wrap gap-2">
              <StoreBadge name="App Store" onClick={() => openModal("register")}><AppleIcon /></StoreBadge>
              <StoreBadge name="Google play" onClick={() => openModal("register")}><PlayIcon /></StoreBadge>
            </div>
          </div>
        </div>

        <div aria-hidden="true" className="pointer-events-none absolute right-[-5vw] top-[55%] z-[2] aspect-[3792/2303] w-[108vw] md:right-[11.2vw] md:top-[22.8%] md:h-[calc(100svh-290px)] md:w-auto">
          <Image src="/paysplit-laptop.png" alt="" fill priority className="object-contain" sizes="(max-width: 768px) 110vw, 70vw" />
          <div className="absolute left-[34.1%] top-[2%] h-[91.3%] w-[64.5%]">
            <Image src="/paysplit-dashboard-preview.png" alt="" fill className="object-contain" sizes="(max-width: 768px) 75vw, 46vw" />
          </div>
        </div>
        <Image src="/paysplit-floor-texture.png" alt="" aria-hidden="true" width={4096} height={955} className="pointer-events-none absolute -bottom-[26.7vh] left-[5.5vw] z-[3] h-[41.2vh] w-[111vw] max-w-none object-fill" sizes="111vw" />
      </section>

      {step && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 px-4 py-6 backdrop-blur-[5px]" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) closeModal(); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="auth-title" className={`relative max-h-[calc(100svh-3rem)] w-full overflow-y-auto rounded-[14px] bg-white text-[#121820] shadow-[0_24px_80px_rgba(0,0,0,.35)] ${step === "success" ? "max-w-[803px]" : "max-w-[468px] px-6 pb-6 pt-7 sm:px-8"}`}>
            {step !== "success" && <button type="button" onClick={closeModal} disabled={busy} aria-label="Close" className="absolute right-4 top-3.5 flex h-7 w-7 items-center justify-center rounded-full text-lg text-[#66717d] transition-colors hover:bg-[#f1f4f6] hover:text-[#1a2733] disabled:opacity-40"><svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5"><path d="m3 3 10 10M13 3 3 13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg></button>}

            {step === "login" && (
              <>
                <div className="mb-3 flex justify-center"><Mark dark /></div>
                <h2 id="auth-title" className="text-center text-xl font-medium">Welcome back</h2>
                <p className="mt-1 text-center text-xs text-[#687581]">Sign in to your PaySplit account</p>
                <form onSubmit={handleLogin} className="mt-5 space-y-3.5">
                  <label className="block text-xs font-medium text-[#394653]">Email address<input className={fieldClass} name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
                  <label className="block text-xs font-medium text-[#394653]">Password<input className={fieldClass} name="password" type="password" autoComplete="current-password" required minLength={1} placeholder="Enter your password" /></label>
                  {error && <p role="alert" className="text-xs text-[#c33d3d]">{error}</p>}
                  <button disabled={busy} className="mt-1 inline-flex h-11 w-full items-center justify-center rounded-lg bg-[#33A7F5] text-sm font-medium text-white transition-colors hover:bg-[#1999e9] disabled:cursor-wait disabled:opacity-60">{busy ? "Signing in..." : "Login"}</button>
                </form>
                <p className="mt-4 text-center text-xs text-[#687581]">Don't have an account? <button type="button" onClick={() => openModal("register")} className="font-medium text-[#168ed4] hover:underline">Create account</button></p>
              </>
            )}

            {step === "register" && (
              <>
                <div className="mb-3 flex justify-center"><Mark dark /></div>
                <h2 id="auth-title" className="text-center text-xl font-medium">Create your account</h2>
                <p className="mt-1 text-center text-xs text-[#687581]">Start organizing your salary with PaySplit</p>
                <form onSubmit={handleRegister} className="mt-5 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block text-xs font-medium text-[#394653]">First name<input className={fieldClass} name="firstName" autoComplete="given-name" required maxLength={80} placeholder="First name" /></label>
                    <label className="block text-xs font-medium text-[#394653]">Last name<input className={fieldClass} name="lastName" autoComplete="family-name" required maxLength={80} placeholder="Last name" /></label>
                  </div>
                  <label className="block text-xs font-medium text-[#394653]">Email address<input className={fieldClass} name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block text-xs font-medium text-[#394653]">Password<input className={fieldClass} name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} placeholder="At least 8 characters" /></label>
                    <label className="block text-xs font-medium text-[#394653]">Confirm password<input className={fieldClass} name="confirmPassword" type="password" autoComplete="new-password" required minLength={8} maxLength={128} placeholder="Repeat password" /></label>
                  </div>
                  {error && <p role="alert" className="text-xs text-[#c33d3d]">{error}</p>}
                  <button disabled={busy} className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-[#33A7F5] text-sm font-medium text-white transition-colors hover:bg-[#1999e9] disabled:cursor-wait disabled:opacity-60">{busy ? "Creating account..." : "Create account"}</button>
                </form>
                <p className="mt-4 text-center text-xs text-[#687581]">Already have an account? <button type="button" onClick={() => openModal("login")} className="font-medium text-[#168ed4] hover:underline">Login</button></p>
              </>
            )}

            {step === "verify" && (
              <>
                <div className="mb-3 flex justify-center"><Mark dark /></div>
                <h2 id="auth-title" className="text-center text-xl font-medium">Please check your email</h2>
                <p className="mt-1 text-center text-xs text-[#687581]">We've sent a code to <span className="font-medium text-[#35414d]">{email}</span></p>
                <form onSubmit={handleVerify} className="mt-6">
                  <div className="flex justify-center gap-1.5 sm:gap-2.5" onPaste={pasteCode}>
                    {Array.from({ length: 6 }, (_, index) => (
                      <input
                        key={index}
                        ref={(element) => { codeRefs.current[index] = element; }}
                        aria-label={`Verification digit ${index + 1}`}
                        className="h-11 w-[34px] rounded-md border border-[#dfe4e8] bg-white text-center text-base text-[#263542] outline-none transition focus:border-[#33A7F5] focus:ring-2 focus:ring-[#33A7F5]/20 sm:h-12 sm:w-11"
                        inputMode="numeric"
                        autoComplete={index === 0 ? "one-time-code" : "off"}
                        pattern="[0-9]*"
                        maxLength={1}
                        value={code[index] === " " ? "" : code[index] || ""}
                        onChange={(event) => updateCode(index, event.target.value)}
                        onKeyDown={(event) => codeKeyDown(index, event)}
                      />
                    ))}
                  </div>
                  <p className="mt-2.5 text-center text-[11px] text-[#7a8590]">Didn't get a code? <button type="button" disabled={busy} onClick={resendCode} className="text-[#168ed4] underline decoration-[#168ed4]/40 underline-offset-2 hover:text-[#0875b5] disabled:opacity-50">Click to resend</button></p>
                  {message && <p role="status" className="mt-2 text-center text-xs text-[#328456]">{message}</p>}
                  {error && <p role="alert" className="mt-2 text-center text-xs text-[#c33d3d]">{error}</p>}
                  <button disabled={busy || !/^\d{6}$/.test(code)} className="mt-3 inline-flex h-11 w-full items-center justify-center rounded-lg bg-[#33A7F5] text-sm font-medium text-white transition-colors hover:bg-[#1999e9] disabled:cursor-not-allowed disabled:opacity-60">{busy ? "Verifying..." : "Verify email"}</button>
                </form>
                <p className="mt-4 text-center text-xs text-[#687581]">Wrong email? <button type="button" onClick={() => openModal("register")} className="font-medium text-[#168ed4] hover:underline">Go back</button></p>
              </>
            )}

            {step === "success" && (
              <>
                <div className="relative flex h-[clamp(180px,33.2vw,267px)] items-center justify-center overflow-hidden bg-[repeating-conic-gradient(from_0deg_at_50%_50%,#ffffff_0deg_18deg,#f7f8fa_18deg_36deg)]">
                  <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.98)_0%,rgba(255,255,255,0.78)_28%,transparent_70%)]" />
                  <div className="relative flex h-[clamp(76px,17.8vw,143px)] w-[clamp(76px,17.8vw,143px)] items-center justify-center rounded-full bg-gradient-to-b from-[#0b1a27] via-[#145b80] to-[#31a9f4] shadow-[0_12px_30px_rgba(20,112,161,0.2)]">
                    <svg aria-hidden="true" viewBox="0 0 72 72" className="h-[55%] w-[55%] fill-none"><path d="m15 37 13 13L57 20" stroke="white" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </div>
                </div>

                <div className="px-4 py-5 text-center sm:px-6 sm:py-6">
                  <h2 id="auth-title" className="text-lg font-medium text-[#111827] sm:text-2xl">Welcome to PaySplit, {firstName || user?.firstName || "there"}</h2>
                  <p className="mx-auto mt-1.5 max-w-[610px] text-xs leading-relaxed text-[#526071] sm:text-sm">Your account and security credentials are confirmed. Let's personalise your profile and set up your salary partitions in under 3 minutes.</p>

                  <div className="mt-4 grid gap-3 text-left sm:grid-cols-2 sm:gap-4">
                    <div className="rounded-2xl border border-[#e3e6ea] px-4 py-3.5 sm:px-5 sm:py-4">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f1f3f5] px-3 py-1 text-[11px] text-[#a0a5ad]">
                        <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3 w-3 fill-current"><path d="m8 1 1.8 4 4.2.4-3.2 2.8.9 4.2L8 10.2l-3.7 2.2.9-4.2L2 5.4 6.2 5z" /></svg>
                        Step 1
                      </span>
                      <h3 className="mt-2.5 text-sm font-semibold text-[#171a1f] sm:text-base">Profile &amp; Identity Verification</h3>
                      <p className="mt-1 text-xs text-[#7c838c]">Biometric liveness</p>
                    </div>
                    <div className="rounded-2xl border border-[#e3e6ea] px-4 py-3.5 sm:px-5 sm:py-4">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f1f3f5] px-3 py-1 text-[11px] text-[#a0a5ad]">
                        <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3 w-3 fill-current"><path d="m8 1 1.8 4 4.2.4-3.2 2.8.9 4.2L8 10.2l-3.7 2.2.9-4.2L2 5.4 6.2 5z" /></svg>
                        Step 2
                      </span>
                      <h3 className="mt-2.5 text-sm font-semibold text-[#171a1f] sm:text-base">Setup Checklist</h3>
                      <p className="mt-1 text-xs text-[#7c838c]">Income, vaults &amp; rules</p>
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 border-t border-[#edf0f2] p-4 sm:grid-cols-2 sm:p-6">
                  <button type="button" onClick={closeModal} className="inline-flex h-11 items-center justify-center rounded-lg border border-[#d9dee4] bg-white px-5 text-sm text-[#526071] transition-colors hover:bg-[#f8fafb] sm:h-[60px]">Go to Dashboard</button>
                  <button type="button" onClick={() => { closeModal(); router.push("/kyc"); }} className="inline-flex h-11 items-center justify-center rounded-lg bg-[#33a7f5] px-5 text-sm text-white transition-colors hover:bg-[#1999e9] sm:h-[60px]">Continue to KYC</button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
