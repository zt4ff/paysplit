"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import SetupChecklistModal, { type SetupState } from "@/app/components/setup-checklist-modal";

type SetupResponse = { user: { firstName: string; lastName: string }; setup: SetupState | null };

function BrandMark() {
  return <svg aria-hidden="true" viewBox="0 0 30 30" className="h-5 w-5 fill-[#31a8f4]"><path d="M4.2 10.3 10.3 4h11.5L7.5 18.3H4.2zM25.8 19.7 19.7 26H8.2l14.3-14.3h3.3z" /></svg>;
}

function IconButton({ label, children }: { label: string; children: ReactNode }) {
  return <button type="button" aria-label={label} className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#e7e9ec] bg-white text-[#25303a] transition-colors hover:bg-[#f6f9fb]">{children}</button>;
}

function formatNaira(amount: number) {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(amount || 0);
}

export default function Dashboard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [setup, setSetup] = useState<SetupState | null>(null);
  const [firstName, setFirstName] = useState("Paul");
  const [modalOpen, setModalOpen] = useState(searchParams.get("setup") === "1");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async () => {
    try {
      const response = await fetch("/api/setup", { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      if (!response.ok) throw new Error(body.error || "We could not load your dashboard.");
      const data = body as SetupResponse;
      setFirstName(data.user?.firstName || "Paul");
      setSetup(data.setup);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not load your dashboard.");
    } finally { setLoading(false); }
  }, [router]);

  useEffect(() => {
    const task = window.setTimeout(() => { void loadDashboard(); }, 0);
    return () => window.clearTimeout(task);
  }, [loadDashboard]);

  const setupComplete = setup?.status === "completed";
  const income = setup?.formData.income;
  const monthlySalary = setupComplete ? income?.salaryAmount ?? 0 : 0;
  const wallet = setupComplete ? setup?.formData.wallet : undefined;
  const recipient = setupComplete ? setup?.formData.recipient : undefined;
  const rule = setupComplete ? setup?.formData.rules : undefined;
  const ruleValue = rule?.allocationMethod === "percentage" ? monthlySalary * (rule.allocationValue / 100) : rule?.allocationValue ?? 0;
  const walletBalance = rule?.destinationType === "wallet" ? ruleValue : 0;
  const beneficiaryBalance = rule?.destinationType === "beneficiary" ? ruleValue : 0;
  const allocatedPercent = rule?.allocationMethod === "percentage" ? rule.allocationValue : monthlySalary !== 0 ? (ruleValue / monthlySalary) * 100 : 0;

  function closeModal() {
    setModalOpen(false);
    if (window.location.search.includes("setup=1")) router.replace("/dashboard", { scroll: false });
  }

  return (
    <main className="min-h-svh bg-[#f7f8fa] text-[#151a1f]">
      <header className="relative z-10 flex h-[54px] items-center justify-between border-b border-[#e9ecef] bg-white px-4 sm:px-8">
        <a href="/dashboard" className="flex items-center gap-2 text-xs font-medium"><BrandMark />Paysplit</a>
        <nav aria-label="Dashboard navigation" className="absolute left-1/2 hidden h-full -translate-x-1/2 items-center gap-1 text-[11px] sm:flex">
          {["Dashboard", "Transactions", "Destination", "Split Rules"].map((item, index) => <a key={item} href="#" className={`flex h-full items-center px-3 transition-colors hover:text-[#168ed4] ${index === 0 ? "border-b-2 border-[#31a8f4] font-medium text-[#1b232b]" : "text-[#434c54]"}`}>{item}</a>)}
        </nav>
        <div className="flex items-center gap-2"><IconButton label="Search"><svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5" strokeLinecap="round"/></svg></IconButton><IconButton label="Notifications"><svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" strokeLinecap="round" strokeLinejoin="round"/></svg></IconButton><span className="flex items-center gap-1.5 rounded-full border border-[#e7e9ec] px-2.5 py-1 text-[11px]"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#edf3f7] text-[9px] font-semibold">{firstName.slice(0, 1).toUpperCase()}</span>{firstName}</span></div>
      </header>

      <section className="relative flex min-h-[190px] items-end overflow-hidden bg-[radial-gradient(ellipse_at_72%_110%,#07354b_0%,#071923_42%,#080b0d_82%)] px-5 pb-5 pt-8 text-white sm:px-8">
        <div className="pointer-events-none absolute inset-0 opacity-30" style={{ backgroundImage: "radial-gradient(circle at 50% 90%, rgba(34,168,244,.18), transparent 48%)" }} />
        <div className="relative z-10">
          <h1 className="text-2xl font-medium tracking-[-.02em] sm:text-[28px]">Good Afternoon, {firstName}!</h1>
          <p className="mt-1 text-[10px] text-white/65">Your salary account at a glance</p>
        </div>
        <article className="absolute left-1/2 top-1/2 hidden w-[250px] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/5 bg-[#04131b]/90 p-4 shadow-xl md:block">
          <div className="flex items-center justify-between text-[9px] text-white/75"><span>◉ &nbsp; Notification</span><button type="button" className="text-[#32b1ff]">View ›</button></div>
          <p className="mt-5 text-xs leading-relaxed">{setupComplete ? "Your salary partition preferences are saved and ready." : "Welcome to PaySplit — your next step is to complete onboarding."}</p>
          <div className="mx-auto mt-5 h-0.5 w-8 bg-[#31a8f4]" />
        </article>
        <div className="relative z-10 ml-auto hidden items-center gap-2 sm:flex"><button className="h-9 rounded-lg border border-white/35 px-4 text-[10px] text-white/85 hover:bg-white/10">Export ⇧</button><button onClick={() => setModalOpen(true)} className="h-9 rounded-lg bg-[#31a8f4] px-4 text-[10px] text-white hover:bg-[#1798e8]">＋ Create Wallet</button></div>
      </section>

      <section className="mx-auto max-w-[1440px] bg-white px-3 pb-4 sm:px-5">
        {!setupComplete && <div className="border-b border-[#eff1f3] px-2 py-3 sm:px-5">
          <div className="flex flex-col gap-3 rounded-xl border border-[#b9e0fa] bg-[linear-gradient(90deg,#f5fbff,#ffffff)] p-3 sm:flex-row sm:items-center sm:px-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#e6f5ff] text-[#31a8f4]"><svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M6 3h8l4 4v14H6zM14 3v5h5M9 12h6M9 16h6" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
            <div className="flex-1"><p className="text-xs font-semibold text-[#168ed4]">Complete Onboarding{setup?.completedSteps.length ? ` · ${setup.completedSteps.length} of 4 steps saved` : ""}</p><p className="mt-0.5 text-[10px] text-[#53606c]">Verify your account to unlock splitting and get a dedicated account number.</p></div>
            <button onClick={() => setModalOpen(true)} className="h-9 shrink-0 rounded-lg bg-[#31a8f4] px-4 text-[10px] font-medium text-white transition hover:bg-[#1597e8]">{setup ? "Continue Setup" : "Complete Onboarding"} →</button>
          </div>
        </div>}

        {error && <div role="alert" className="mx-2 mt-4 rounded-lg bg-[#fff4f4] px-4 py-3 text-xs text-[#b43e45]">{error} <button onClick={() => { setError(""); setLoading(true); void loadDashboard(); }} className="ml-2 underline">Retry</button></div>}
        {loading ? <div className="flex h-64 items-center justify-center text-xs text-[#7d8791]">Loading your account...</div> : <>
          <div className="grid gap-3 py-4 sm:grid-cols-2 lg:grid-cols-[1.45fr_1fr_1fr_1fr]">
            <div className="flex min-h-[105px] flex-col justify-center px-2 sm:px-4"><p className="text-[10px] text-[#505a64]">Salary Account Balance</p><p className="mt-1 text-[27px] font-semibold tracking-[-.04em]">{formatNaira(monthlySalary)}</p><p className="mt-1 text-[9px] text-[#89929a]">•••••2345 {firstName} Clarke <button type="button" className="ml-2 text-[#168ed4] underline">View Account Details</button></p></div>
            {[{ title: "Split Allocation", amount: formatNaira(ruleValue), subtitle: setupComplete ? `${allocatedPercent}% of salary` : "No set rule", icon: "⌁" }, { title: "Total in Wallets", amount: formatNaira(walletBalance), subtitle: setupComplete && wallet ? `${wallet.walletName}` : "No wallet created", icon: "›" }, { title: "Expected Next Split Run", amount: setupComplete ? `Day ${income?.payday ?? "—"}` : "–", subtitle: "Fund Status: unavailable", icon: "›" }].map((card) => <article key={card.title} className="rounded-xl bg-[linear-gradient(135deg,#eaf6ff,#f8fbfd)] p-3"><div className="flex items-center justify-between text-[10px] text-[#36434f]"><span>{card.title}</span><span>{card.icon}</span></div><p className="mt-4 text-lg font-semibold tracking-[-.03em]">{card.amount}</p><p className="mt-1 text-[9px] text-[#6f7983]">{card.subtitle}</p></article>)}
          </div>

          <div className="grid gap-3 lg:grid-cols-[minmax(0,1.65fr)_minmax(260px,.72fr)]">
            <section className="rounded-2xl border border-[#e9ecef] p-3 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-[11px] font-medium">Salary Allocation &amp; Split Cash Flow</h2><p className="mt-1 text-lg font-semibold">{formatNaira(monthlySalary)} <span className="ml-1 text-[9px] font-normal text-[#27ae62]">+18% <span className="text-[#737e87]">from last month</span></span></p></div><div className="flex items-center gap-3 text-[9px] text-[#505a64]"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-[#31a8f4]"/>Wallets</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-[#171a1d]"/>Beneficiaries</span><button className="rounded-lg border border-[#e9ecef] px-2 py-2">Dec 01 - Dec 09⌄</button></div></div>
              <div className="mt-4 h-[250px] overflow-hidden sm:h-[300px]">
                <svg viewBox="0 0 760 300" preserveAspectRatio="none" className="h-full w-full" role="img" aria-label="Salary cash flow chart">
                  {[36, 82, 128, 174, 220, 266].map((y, i) => <g key={y}><line x1="44" x2="752" y1={y} y2={y} stroke={i === 4 ? "#a2a6aa" : "#edf0f2"} strokeDasharray={i === 4 ? "5 5" : "0"}/><text x="2" y={y + 3} fill="#69737c" fontSize="9">{["₦65", "₦45", "₦25", "₦0", "-₦25", "-₦45"][i]}</text></g>)}
                  {["Jun 25", "Jul 25", "Aug 25", "Sep 25", "Oct 25", "Nov 25", "Dec 25", "Jan 25", "Feb 25"].map((month, i) => { const x = 56 + i * 77; const heights = setupComplete ? [45, 58, 72, 55, 96, 80, 62, 70, 50] : Array(9).fill(0); const barHeight = heights[i]; return <g key={month}><line x1={x + 19} x2={x + 19} y1="30" y2="266" stroke="#f1f3f4" strokeDasharray="3 4"/>{barHeight > 0 && <rect x={x} y={174 - barHeight} width="38" height={barHeight} rx="7" fill="#e7f5ff"/>}{barHeight > 0 && <line x1={x} x2={x + 38} y1={174 - barHeight} y2={174 - barHeight} stroke="#31a8f4" strokeWidth="2"/>}<text x={x - 1} y="290" fill="#69737c" fontSize="9">{month}</text></g>; })}
                  {setupComplete && <><line x1="430" x2="430" y1="28" y2="266" stroke="#80878d" strokeDasharray="5 5"/><rect x="410" y="120" width="40" height="54" rx="8" fill="#31a8f4"/><path d="M410 160h40v7a7 7 0 0 1-7 7h-26a7 7 0 0 1-7-7z" fill="#161a1d"/></>}
                </svg>
              </div>
            </section>

            <section className="rounded-2xl border border-[#e9ecef] p-3 sm:p-4"><div className="flex items-center justify-between"><h2 className="text-[11px] font-medium">Salary Partition</h2><button onClick={() => setModalOpen(true)} className="text-[10px] text-[#168ed4]">See rules ›</button></div>
              <div className="mt-3 flex min-h-[210px] flex-col items-center justify-center rounded-xl border border-[#edf0f2]">
                <div className="relative flex h-32 w-32 items-center justify-center rounded-full" style={{ background: `conic-gradient(#31a8f4 0 ${setupComplete ? Math.max(0, Math.min(100, allocatedPercent)) : 0}%, #e8eaec ${setupComplete ? Math.max(0, Math.min(100, allocatedPercent)) : 0}% 100%)` }}><div className="flex h-[108px] w-[108px] flex-col items-center justify-center rounded-full bg-white ring-1 ring-dashed ring-[#d5d9dd]"><span className="text-[8px]">Salary Remaining</span><strong className="mt-1 text-sm">{formatNaira(monthlySalary - walletBalance - beneficiaryBalance)}</strong><span className="mt-1 text-[8px] text-[#27ae62]">{100 - allocatedPercent}% Left</span></div></div>
                {!setupComplete && <p className="mt-3 text-[9px] text-[#7d8791]">Complete setup to see your partitions</p>}
              </div>
              <div className="mt-3 grid grid-cols-2 divide-x divide-[#e7e9ec]"><div className="px-2"><p className="text-xs font-semibold">{formatNaira(walletBalance)}</p><p className="text-[9px] text-[#78838c]">Wallets</p></div><div className="px-3"><p className="text-xs font-semibold">{formatNaira(beneficiaryBalance)}</p><p className="text-[9px] text-[#78838c]">Beneficiaries</p></div></div>
            </section>
          </div>

          <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1.65fr)_minmax(260px,.72fr)]">
            <section className="rounded-2xl border border-[#e9ecef] p-3 sm:p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-[11px] font-medium">Recent Activity &amp; Splits</h2><div className="flex gap-1"><input aria-label="Search activity" placeholder="⌕ Search" className="w-24 rounded-lg border border-[#e9ecef] px-2 py-1.5 text-[9px] sm:w-32"/><button className="rounded-lg bg-[#f4f5f6] px-2 py-1.5 text-[9px]">All Transactions</button><button className="rounded-lg px-2 py-1.5 text-[9px]">Wallets</button></div></div>
              <div className="mt-3 overflow-hidden rounded-xl border border-[#e9ecef]"><div className="grid grid-cols-[1.5fr_1fr_.8fr_.8fr] border-b border-[#edf0f2] px-3 py-2 text-[8px] text-[#77818a]"><span>Destination / Rule</span><span>Category</span><span>Date</span><span>Amount</span></div>{setupComplete ? <div className="grid grid-cols-[1.5fr_1fr_.8fr_.8fr] px-3 py-3 text-[9px]"><span>{rule?.ruleName ?? "Salary partition"}</span><span className="text-[#66717a]">{rule?.destinationType === "wallet" ? wallet?.category : recipient?.bankName}</span><span>Today</span><span className="text-[#168ed4]">{formatNaira(ruleValue)}</span></div> : <div className="flex h-[110px] flex-col items-center justify-center text-center"><p className="text-xs font-medium">No activity yet</p><p className="mt-1 text-[9px] text-[#77818a]">Activities will be displayed here.</p></div>}</div><p className="mt-2 text-[9px] text-[#9099a1]">{setupComplete ? "Showing your saved demo preferences" : "Showing 0 of 0 activity entries"}</p></section>
            <section className="rounded-2xl border border-[#e9ecef] p-3 sm:p-4"><div className="flex items-center justify-between"><h2 className="text-[11px] font-medium">Wallets</h2><button onClick={() => setModalOpen(true)} className="text-[#737d86]">›</button></div>{setupComplete && wallet ? <div className="mt-3 flex items-center gap-2 rounded-lg p-2" style={{ backgroundColor: `${wallet.accentColor === "Green" ? "#0ab32d" : wallet.accentColor === "Blue" ? "#31a8f4" : wallet.accentColor === "Purple" ? "#8e45df" : "#f28a27"}14` }}><span className="flex h-7 w-7 items-center justify-center rounded-md bg-white/80 text-xs">◇</span><span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-medium">{wallet.walletName}</span><span className="text-[8px] text-[#747f88]">{wallet.category}</span></span><strong className="text-[10px]">{formatNaira(walletBalance)}</strong></div> : <div className="flex min-h-[145px] flex-col items-center justify-center text-center"><p className="text-xs font-medium">No wallet yet</p><p className="mt-1 text-[9px] text-[#77818a]">Complete setup to create your savings pockets.</p><button onClick={() => setModalOpen(true)} className="mt-2 rounded-md bg-[#31a8f4] px-3 py-1.5 text-[9px] text-white hover:bg-[#1597e8]">{setupComplete ? "Create wallet" : "Complete setup"}</button></div>}</section>
          </div>
        </>}
      </section>

      {modalOpen && !loading && <SetupChecklistModal initialSetup={setup} onClose={closeModal} onStateChange={setSetup} />}
    </main>
  );
}
