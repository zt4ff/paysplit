"use client";

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import { Arimo, Inter } from "next/font/google";
import { useRouter, useSearchParams } from "next/navigation";
import AppHeader, { Icon } from "@/app/components/app-header";
import { loadNotifications, type AppNotification } from "@/app/components/notification-bell";
import AccountDetailsModal, { type CollectionAccount } from "@/app/components/account-details-modal";
import SetupChecklistModal, { type SetupState } from "@/app/components/setup-checklist-modal";

type AccountsResponse = { collectionBalanceKobo: string; walletsBalanceKobo: string; wallets: { balanceKobo: string }[] };
type SetupResponse = { user: { firstName: string; lastName: string }; setup: SetupState | null };
type ActivityFilter = "all" | "wallets" | "beneficiaries";

const inter = Inter({ subsets: ["latin"] });
const arimo = Arimo({ subsets: ["latin"], weight: ["400", "700"] });

type SplitItem = { id: string; ruleName: string; destinationType: "wallet" | "beneficiary"; destinationName: string; category: string; amountKobo: string; status: "completed" | "pending" | "failed" | "reversed" | "skipped"; reason: string | null };
type SplitRun = { id: string; createdAt: string; items: SplitItem[] };

const SPLIT_STATUS: Record<SplitItem["status"], { label: string; className: string }> = {
  completed: { label: "Completed", className: "bg-[#edf7ee] text-[#11b01e]" },
  pending: { label: "Processing", className: "bg-[#f9f9f9] text-[#555653]" },
  failed: { label: "Failed", className: "bg-[#f7eded] text-[#af4b4b]" },
  reversed: { label: "Returned", className: "bg-[#f7eded] text-[#af4b4b]" },
  skipped: { label: "Skipped", className: "bg-[#f9f9f9] text-[#555653]" },
};
const SKIP_REASONS: Record<string, string> = {
  insufficient_funds: "Not enough was left of this pay-in to cover the full amount.",
  below_minimum: "The share was under the ₦1 minimum for a bank transfer.",
  nothing_to_allocate: "Nothing was left of this pay-in for this rule.",
};

const ACTIVITY_FILTERS: { id: ActivityFilter; label: string }[] = [
  { id: "all", label: "All Transactions" },
  { id: "wallets", label: "Wallets" },
  { id: "beneficiaries", label: "Beneficiaries" },
];
const WALLET_ACCENTS: Record<string, { tint: string; solid: string }> = {
  Green: { tint: "#eaffed", solid: "#0f9523" },
  Orange: { tint: "#ffede8", solid: "#fc4f24" },
  Purple: { tint: "#f0e5ff", solid: "#8a38f5" },
  Blue: { tint: "#eaf6ff", solid: "#33a7f5" },
};

function radialGlow(width: number, height: number, opacity: number, transform: string, midStop = false) {
  const stops = `<stop stop-color='rgba(51,167,245,1)' offset='0'/>${midStop ? "<stop stop-color='rgba(51,167,245,0.75)' offset='0.45'/>" : ""}<stop stop-color='rgba(51,167,245,0)' offset='1'/>`;
  return `url("data:image/svg+xml;utf8,<svg viewBox='0 0 ${width} ${height}' xmlns='http://www.w3.org/2000/svg' preserveAspectRatio='none'><rect width='100%' height='100%' fill='url(%23g)' opacity='${opacity}'/><defs><radialGradient id='g' gradientUnits='userSpaceOnUse' cx='0' cy='0' r='10' gradientTransform='matrix(${transform})'>${stops}</radialGradient></defs></svg>")`;
}

const HERO_BACKGROUND = `${radialGlow(1440, 341, 0.23, "44.64 0 0 -36.146 964.8 381.92", true)}, ${radialGlow(1440, 341, 0.31, "53.28 0 0 -37.51 187.2 392.15")}, linear-gradient(90deg, #000 0%, #121212 100%)`;
const cardBackground = (opacity: number, base: string) => `${radialGlow(329, 323, opacity, "16.8 10.3 34.577 -56.398 79.5 260.5", true)}, linear-gradient(${base}, ${base})`;

// Plot geometry from the mockup: 856 x 298, nine 95px columns with 77px bars, zero line at 148.
const PLOT_WIDTH = 856;
const ZERO_Y = 148;
const GRID_LINES = [20, 62, 104, 190, 232, 274];
const AXIS_STEPS = [3, 2, 1, 0, -1, -2, -3];
// Three 42px grid steps on each side of the zero line.
const BAR_MAX = 126;

type CashFlowMonth = { month: string; payInsKobo: string; walletsKobo: string; beneficiariesKobo: string };
type CashFlow = { months: CashFlowMonth[]; payInsThisMonthKobo: string; changePercent: number | null };

const monthDate = (month: string) => new Date(`${month}-01T00:00:00Z`);
const monthLabel = (month: string, long = false) => monthDate(month).toLocaleDateString("en-US", long ? { month: "long", year: "numeric", timeZone: "UTC" } : { month: "short", year: "2-digit", timeZone: "UTC" });
const compactNaira = (naira: number) => `₦${new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(naira)}`;

/** The smallest 1, 2 or 5 x 10^n that three grid steps of it cover `naira`. */
function axisStep(naira: number) {
  const raw = Math.max(naira, 1) / 3;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((factor) => factor * power).find((step) => step >= raw) ?? 10 * power;
}
const pct = (value: number) => `${(value / PLOT_WIDTH) * 100}%`;

function formatNaira(amount: number) {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(amount || 0);
}

function formatKobo(kobo: string | undefined) {
  const naira = Number(kobo ?? 0) / 100;
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: Number.isInteger(naira) ? 0 : 2, maximumFractionDigits: 2 }).format(naira);
}

function formatPercent(value: number) {
  return `${Math.round(value * 10) / 10}%`;
}

function ordinal(day: number) {
  const tens = day % 100;
  if (tens >= 11 && tens <= 13) return `${day}th`;
  return `${day}${["th", "st", "nd", "rd"][day % 10] ?? "th"}`;
}

function greetingFor(now: Date) {
  const hour = now.getHours();
  return hour < 12 ? "Good Morning" : hour < 17 ? "Good Afternoon" : "Good Evening";
}

function nextPayday(now: Date, payday: number) {
  const on = (year: number, month: number) => new Date(year, month, Math.min(payday, new Date(year, month + 1, 0).getDate()));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const thisMonth = on(now.getFullYear(), now.getMonth());
  return thisMonth >= today ? thisMonth : on(now.getFullYear(), now.getMonth() + 1);
}

const shortDate = (date: Date) => date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function NotificationCard({ message, className, style, onView }: { message: string; className: string; style: CSSProperties; onView?: () => void }) {
  return (
    <div className={`flex h-[323px] w-[329px] flex-col gap-12 rounded-[20px] px-5 pt-5 ${className}`} style={style}>
      <div className="flex w-full items-center justify-between text-sm">
        <span className="flex items-center gap-2 text-white"><Icon name="notification-white" size={14} />Notification</span>
        {onView ? <button type="button" onClick={onView} className="flex items-center gap-2 text-[#33a7f5]">View<Icon name="arrow-right-blue-14" size={14} /></button> : <span className="flex items-center gap-2 text-[#33a7f5]">View<Icon name="arrow-right-blue-14" size={14} /></span>}
      </div>
      <p className="line-clamp-3 text-lg leading-[27px] text-white">{message}</p>
    </div>
  );
}

function MetricCard({ title, value, onOpen, children }: { title: string; value: string; onOpen: () => void; children: ReactNode }) {
  return (
    <article className="flex h-[168px] min-w-0 flex-1 flex-col gap-1 rounded-[20px] bg-gradient-to-b from-[#eaf6ff] to-[#eaf6ff00] p-5">
      <div className="flex w-full items-center justify-between">
        <h2 className="text-base font-normal">{title}</h2>
        <button type="button" aria-label={`Open ${title}`} onClick={onOpen}><Icon name="arrow-right" size={18} /></button>
      </div>
      <p className="h-20 w-full truncate pt-9 text-[32px] font-semibold leading-10">{value}</p>
      <div className="flex w-full items-center justify-between gap-2 text-sm">{children}</div>
    </article>
  );
}

function PartitionGauge({ walletShare, beneficiaryShare, remaining, remainingPercent }: { walletShare: number; beneficiaryShare: number; remaining: string; remainingPercent: string }) {
  const radius = 89;
  const circumference = 2 * Math.PI * radius;
  const pad = 8;
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  const beneficiaries = clamp(beneficiaryShare);
  const wallets = clamp(Math.min(walletShare, 1 - beneficiaries));
  const arc = (from: number, to: number, color: string) => {
    const length = (to - from) * circumference - pad * 2;
    if (length <= 0) return null;
    return <circle cx="100" cy="100" r={radius} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-(from * circumference + pad)} />;
  };
  return (
    <div className="relative flex size-[200px] flex-col items-center justify-center">
      <svg viewBox="0 0 200 200" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
        {arc(beneficiaries, 1 - wallets, "#e4e4e4")}
        {arc(0, beneficiaries, "#171918")}
        {arc(1 - wallets, 1, "#33a7f5")}
      </svg>
      <Image src="/dashboard/balance-ring.png" alt="" width={172} height={172} className="absolute left-[14px] top-[14px] size-[172px] max-w-none" />
      <div className="relative flex flex-col items-center gap-2">
        <p className="text-[10px] font-medium text-black">Salary Remaining</p>
        <p className="text-[22px] font-semibold leading-none">{remaining}</p>
        <p className="text-[10px] text-[#11b01e]">{remainingPercent} Left</p>
      </div>
    </div>
  );
}

function CashFlowChart({ months }: { months: CashFlowMonth[] }) {
  const [picked, setPicked] = useState<number | null>(null);
  const values = months.map((month) => ({ wallets: Number(month.walletsKobo) / 100, beneficiaries: Number(month.beneficiariesKobo) / 100 }));
  const step = axisStep(Math.max(0, ...values.flatMap((value) => [value.wallets, value.beneficiaries])));
  const height = (naira: number) => (naira <= 0 ? 0 : Math.max(4, Math.round((naira / (step * 3)) * BAR_MAX)));
  const hasData = values.some((value) => value.wallets > 0 || value.beneficiaries > 0);
  const latest = values.findLastIndex((value) => value.wallets > 0 || value.beneficiaries > 0);
  const selected = picked ?? (latest < 0 ? null : latest);
  const column = PLOT_WIDTH / Math.max(months.length, 1);
  return (
    <div className="w-full overflow-x-auto">
      <div className="flex min-w-[620px] items-start gap-4">
        <div className="relative h-[298px] w-[34px] shrink-0 text-center text-[11px] text-[#555653]">
          {AXIS_STEPS.map((steps, index) => <p key={steps} className="absolute left-1/2 w-[44px] -translate-x-1/2 leading-none" style={{ top: 15 + index * 42 }}>{steps < 0 ? "-" : ""}{steps === 0 ? "₦0" : compactNaira(Math.abs(steps) * step)}</p>)}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="relative h-[298px] w-full border-b border-l border-[#e4e4e4]" role="group" aria-label="Money moved into wallets and sent to beneficiaries, by month">
            {GRID_LINES.map((top) => <div key={top} className="absolute inset-x-0 border-t border-[#f0f0f0]" style={{ top }} />)}
            {months.map((month, index) => <div key={month.month} className="absolute inset-y-0 border-l border-dashed border-[#e4e4e4]" style={{ left: pct((index + 1) * column - 1) }} />)}
            <div className="absolute inset-x-0 border-t-[1.5px] border-dashed border-[#7c7c7c]" style={{ top: ZERO_Y - 1 }} />
            {!hasData && <p className="absolute inset-x-0 top-[96px] text-center text-sm text-[#555653]">Your splits will show here after your first pay-in.</p>}
            {months.map((month, index) => {
              const active = index === selected;
              const up = height(values[index].wallets);
              const down = height(values[index].beneficiaries);
              return (
                <button key={month.month} type="button" onMouseEnter={() => setPicked(index)} onFocus={() => setPicked(index)} onClick={() => setPicked(index)}
                  aria-label={`${monthLabel(month.month, true)}: ${formatNaira(values[index].wallets)} into wallets, ${formatNaira(values[index].beneficiaries)} to beneficiaries`}
                  className="absolute inset-y-0 outline-none focus-visible:ring-2 focus-visible:ring-[#33a7f5]" style={{ left: pct(9 + index * column), width: pct(column - 18) }}>
                  {up > 0 && <>
                    <span className={`absolute inset-x-0 rounded-t-[20px] ${active ? "bg-[#33a7f5]" : "bg-gradient-to-b from-[#eaf6ff] to-[#ffffff00]"}`} style={{ top: ZERO_Y - up, height: up }} />
                    <span className="absolute inset-x-0 h-0.5 bg-[#33a7f5]" style={{ top: ZERO_Y - up }} />
                  </>}
                  {down > 0 && <>
                    <span className={`absolute inset-x-0 rounded-b-[18px] ${active ? "bg-[#191a19]" : "bg-gradient-to-b from-[#ffffff00] to-[#f4f4f3]"}`} style={{ top: ZERO_Y, height: down }} />
                    <span className="absolute inset-x-0 h-0.5 bg-[#171918]" style={{ top: ZERO_Y + down }} />
                  </>}
                </button>
              );
            })}
            {selected !== null && hasData && (() => {
              const center = (selected + 0.5) * column;
              const left = selected >= months.length - 2;
              return <>
                <div className="pointer-events-none absolute inset-y-0 border-l-[1.5px] border-dashed border-[#555653]" style={{ left: pct(center - 1) }} />
                <div className="pointer-events-none absolute size-3 -translate-x-1/2 rounded-full border-[1.5px] border-[#33a7f5] bg-white" style={{ left: pct(center), top: ZERO_Y - 7 }} />
                <div className="pointer-events-none absolute flex w-[166px] flex-col gap-3 rounded-xl border border-[#e4e4e4] bg-white p-3" style={left ? { right: `calc(${pct(PLOT_WIDTH - center)} + 12px)`, top: 40 } : { left: `calc(${pct(center)} + 12px)`, top: 40 }}>
                  <p className="text-xs text-[#555653]">{monthLabel(months[selected].month, true)}</p>
                  <p className="flex items-center gap-2 text-sm font-medium text-black"><i className="size-[7px] rounded-full bg-[#33a7f5]" />+{formatNaira(values[selected].wallets)}</p>
                  <p className="flex items-center gap-2 text-sm font-medium text-black"><i className="size-[7px] rounded-full bg-[#171918]" />-{formatNaira(values[selected].beneficiaries)}</p>
                </div>
              </>;
            })()}
          </div>
          <div className="flex w-full text-center text-sm text-[#555653]">{months.map((month) => <p key={month.month} className="min-w-0 flex-1">{monthLabel(month.month)}</p>)}</div>
        </div>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [setup, setSetup] = useState<SetupState | null>(null);
  const [accounts, setAccounts] = useState<AccountsResponse | null>(null);
  const [collectionAccount, setCollectionAccount] = useState<CollectionAccount | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [now, setNow] = useState<Date | null>(null);
  const [modalOpen, setModalOpen] = useState(searchParams.get("setup") === "1");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [balanceHidden, setBalanceHidden] = useState(false);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [activitySearch, setActivitySearch] = useState("");
  const [latest, setLatest] = useState<AppNotification | null>(null);
  const [cashFlow, setCashFlow] = useState<CashFlow | null>(null);
  const [splitRuns, setSplitRuns] = useState<SplitRun[]>([]);
  const [splitting, setSplitting] = useState(false);
  const [splitMessage, setSplitMessage] = useState("");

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
      setFirstName(data.user?.firstName || "");
      setLastName(data.user?.lastName || "");
      setSetup(data.setup);
      const collectionResponse = await fetch("/api/collection-account", { cache: "no-store" });
      if (collectionResponse.ok) {
        const { account } = await collectionResponse.json();
        setCollectionAccount(account);
        // Pick up any pay-in the bank has confirmed since the last visit; balances still load if this fails.
        if (account) await fetch("/api/collection-account/sync", { method: "POST" }).catch(() => null);
      }
      const accountsResponse = await fetch("/api/accounts", { cache: "no-store" });
      if (!accountsResponse.ok) throw new Error("We could not load your balances.");
      setAccounts(await accountsResponse.json());
      setLatest((await loadNotifications())?.notifications[0] ?? null);
      const analyticsResponse = await fetch("/api/analytics", { cache: "no-store" });
      if (analyticsResponse.ok) setCashFlow(await analyticsResponse.json());
      const splitsResponse = await fetch("/api/splits", { cache: "no-store" });
      if (splitsResponse.ok) setSplitRuns((await splitsResponse.json()).runs);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not load your dashboard.");
    } finally {
      setNow(new Date());
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const task = window.setTimeout(() => { void loadDashboard(); }, 0);
    return () => window.clearTimeout(task);
  }, [loadDashboard]);

  const runSplit = async () => {
    setSplitting(true);
    setSplitMessage("");
    try {
      const response = await fetch("/api/splits/run", { method: "POST" });
      const body = await response.json().catch(() => ({}));
      setSplitMessage(response.ok ? "Split started." : body.error || "We could not run the split. Please try again.");
      if (response.ok) await loadDashboard();
    } catch {
      setSplitMessage("We could not run the split. Please try again.");
    } finally {
      setSplitting(false);
    }
  };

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
  const remainingPercent = Math.max(0, 100 - allocatedPercent);
  const payday = setupComplete && income && now ? nextPayday(now, income.payday) : null;
  const zero = setupComplete ? formatNaira(0) : "₦0.0";
  const money = (amount: number) => (setupComplete ? formatNaira(amount) : zero);

  const ruleMatchesFilter = activityFilter === "all" || (activityFilter === "wallets" ? rule?.destinationType === "wallet" : rule?.destinationType === "beneficiary");
  const ruleMatchesSearch = !activitySearch.trim() || `${rule?.ruleName ?? ""} ${rule?.destinationName ?? ""}`.toLowerCase().includes(activitySearch.trim().toLowerCase());
  const activityRows = rule && ruleMatchesFilter && ruleMatchesSearch ? [rule] : [];
  const allSplitItems = splitRuns.flatMap((run) => run.items.map((item) => ({ ...item, date: new Date(run.createdAt) })));
  const splitRows = allSplitItems.filter((item) =>
    (activityFilter === "all" || (activityFilter === "wallets" ? item.destinationType === "wallet" : item.destinationType === "beneficiary"))
    && (!activitySearch.trim() || `${item.ruleName} ${item.destinationName}`.toLowerCase().includes(activitySearch.trim().toLowerCase())));
  const hasSplits = allSplitItems.length > 0;
  const salaryHasMoney = BigInt(accounts?.collectionBalanceKobo ?? "0") > BigInt(0);
  const walletAccent = WALLET_ACCENTS[wallet?.accentColor ?? ""] ?? WALLET_ACCENTS.Blue;
  const walletIcon = wallet?.category === "Travel" ? "airplane" : wallet?.category === "Emergency" ? "health" : "wallet";
  const notification = latest ? `${latest.title}. ${latest.body}` : setupComplete ? "Your salary partition preferences are saved and ready for your next payday." : "Welcome to Paysplit your next step is to complete onboarding.";
  const openSetup = () => setModalOpen(true);

  function closeModal() {
    setModalOpen(false);
    if (window.location.search.includes("setup=1")) router.replace("/dashboard", { scroll: false });
  }

  return (
    <main className={`${inter.className} isolate flex min-h-svh flex-col items-center bg-[#fbfdff] text-[#171918]`}>
      <AppHeader active="Dashboard" firstName={firstName} />

      <section className="relative z-[3] flex min-h-[341px] w-full shrink-0 flex-col justify-end overflow-hidden px-4 pb-5 pt-10 sm:px-9" style={{ backgroundImage: HERO_BACKGROUND }}>
        <div className="absolute left-[calc(50%+72.5px)] top-[98px] hidden h-[415px] w-[469px] -translate-x-1/2 lg:block">
          <div aria-hidden="true" className="absolute left-[71.87px] top-[128.27px] flex h-[346px] w-[352px] items-center justify-center"><NotificationCard message={notification} className="flex-none rotate-[4.21deg] opacity-15" style={{ backgroundImage: cardBackground(0.55, "rgba(0,0,0,0.24)") }} /></div>
          <div aria-hidden="true" className="absolute left-[34.5px] top-[47.33px] flex h-[340px] w-[346px] items-center justify-center"><NotificationCard message={notification} className="flex-none rotate-[3.1deg] opacity-35" style={{ backgroundImage: cardBackground(0.55, "#000") }} /></div>
          <NotificationCard message={notification} className="absolute left-0 top-0" style={{ backgroundImage: cardBackground(0.23, "#000") }} onView={latest ? () => router.push(latest.href) : openSetup} />
        </div>
        <div className="relative flex w-full flex-wrap items-end justify-between gap-5">
          <div className="flex flex-col gap-3">
            <h1 className={`${arimo.className} text-[28px] font-normal leading-none text-white sm:text-[38px]`}>{now ? greetingFor(now) : "Welcome"}{firstName ? `, ${firstName}!` : "!"}</h1>
            <p className="min-h-[19px] text-base leading-none text-[#c1c1c1]">{now && <><span className="font-medium text-white">{now.toLocaleDateString("en-US", { weekday: "long" })},</span> {now.toLocaleDateString("en-US", { month: "long" })} {ordinal(now.getDate())}, {now.getFullYear()}</>}</p>
          </div>
          <div aria-hidden="true" className="hidden w-[50px] gap-0.5 lg:flex"><i className="h-1 flex-1 rounded-full bg-[#33a7f5]" /><i className="h-1 w-2 rounded-full bg-[#17415d]" /><i className="h-1 w-2 rounded-full bg-[#17415d]" /></div>
          <div className="flex items-center justify-end gap-3 lg:w-[375px]">
            <a href="/api/transactions/statement" download className="flex h-[60px] items-center justify-center gap-2 rounded-xl bg-black/20 px-5 text-sm text-white shadow-[0_0_1px_0_#00000040] ring-1 ring-white/10 transition-colors hover:bg-white/10">Export<Icon name="export" size={16} /></a>
            <button type="button" onClick={() => (setupComplete ? router.push("/destinations") : openSetup())} className="flex h-[60px] items-center gap-2 rounded-xl bg-[#33a7f5] px-5 text-sm text-white shadow-[0_0_1px_0_#00000040] transition-colors hover:bg-[#1f97e8]"><Icon name="add" size={16} />Create Wallet</button>
          </div>
        </div>
      </section>

      {!loading && !setupComplete && (
        <section className="z-[3] w-full px-4 pt-5 sm:px-9">
          <div className="border-b border-[#e4e4e4] bg-white px-3 py-4 sm:px-7">
            <div className="flex flex-col gap-4 rounded-[20px] border-[0.5px] border-[#33a7f5] p-5 sm:flex-row sm:items-center sm:justify-between" style={{ backgroundImage: "linear-gradient(90deg, rgba(255,255,255,0.05) 0%, rgba(51,167,245,0.05) 100%), linear-gradient(#fff, #fff)" }}>
              <div className="flex items-start gap-4">
                <Image src="/dashboard/onboarding.png" alt="" width={38} height={48} className="h-12 w-[38px] shrink-0" />
                <div className="flex flex-col justify-center">
                  <p className="bg-gradient-to-r from-[#33a7f5] to-black bg-clip-text text-base font-semibold leading-normal text-transparent">Complete Onboarding{setup?.completedSteps.length ? ` · ${setup.completedSteps.length} of 4 steps saved` : ""}</p>
                  <p className="text-sm leading-6 text-[#101010]">Verify your account to unlock splitting and get a dedicated account number</p>
                </div>
              </div>
              <button type="button" onClick={openSetup} className="flex h-[60px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#33a7f5] px-5 text-sm text-white shadow-[0_0_1px_0_#00000040] transition-colors hover:bg-[#1f97e8]">{setup ? "Continue Setup" : "Complete Onboarding"}<Icon name="arrow-right-white" size={16} /></button>
            </div>
          </div>
        </section>
      )}

      {error && <div role="alert" className="mx-4 mt-5 self-stretch rounded-xl bg-[#f7eded] px-4 py-3 text-sm text-[#af4b4b] sm:mx-9">{error} <button type="button" onClick={() => { setError(""); setLoading(true); void loadDashboard(); }} className="ml-2 underline">Retry</button></div>}

      {loading ? <div className="flex h-64 items-center justify-center text-sm text-[#555653]">Loading your account...</div> : <>
        <section className="z-[2] w-full px-4 py-5 sm:px-9">
          <div className="flex flex-col gap-5 xl:flex-row xl:items-end">
            <div className="flex h-[168px] w-full shrink-0 flex-col justify-end gap-[13px] pt-6 xl:w-[428px]">
              <p className="text-base leading-none">Salary Account Balance</p>
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <p className={`${arimo.className} text-[40px] font-bold leading-none sm:text-[50px]`}>{balanceHidden ? "₦••••••" : accounts && accounts.collectionBalanceKobo !== "0" ? formatKobo(accounts.collectionBalanceKobo) : "₦0.00"}</p>
                  <button type="button" aria-label={balanceHidden ? "Show balance" : "Hide balance"} aria-pressed={balanceHidden} onClick={() => setBalanceHidden((hidden) => !hidden)} className={balanceHidden ? "opacity-50" : ""}><Icon name="eye" size={34} /></button>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-sm leading-none">
                  <p className="text-[#555653]">{[firstName, lastName].filter(Boolean).join(" ")}{collectionAccount?.bankAccounts[0] ? ` · ${collectionAccount.bankAccounts[0].bankName} ••••${collectionAccount.bankAccounts[0].accountNumber.slice(-4)}` : ""}</p>
                  <button type="button" onClick={() => setAccountOpen(true)} className="font-medium text-[#33a7f5] underline">{collectionAccount ? "View Account Details" : "Get Account Number"}</button>
                </div>
              </div>
            </div>
            <div className="grid min-w-0 flex-1 gap-5 md:grid-cols-3">
            <MetricCard title="Split Allocation" value={money(ruleValue)} onOpen={openSetup}>
              <p className="text-[#555653]">{rule ? "1 Split running" : "No set rule"}</p>
              {rule && <p className="flex items-center gap-1 text-[#11b01e]"><Icon name="arrow-up" size={15} />{formatPercent(allocatedPercent)} of Salary</p>}
            </MetricCard>
            <MetricCard title="Total in Wallets" value={setupComplete ? formatKobo(accounts?.walletsBalanceKobo) : zero} onOpen={openSetup}>
              <p className="text-[#555653]">Active wallets</p>
              <p className="truncate text-black">{wallet ? "1 Target wallet" : "No wallet created"}</p>
            </MetricCard>
            <MetricCard title="Expected Next Split Run" value={payday ? shortDate(payday) : "–"} onOpen={openSetup}>
              <p className="text-[#555653]">Fund Status:</p>
              <span className={`rounded-[20px] px-1.5 py-1 text-xs font-medium leading-[1.4] ${salaryHasMoney ? "bg-[#edf7ee] text-[#11b01e]" : "bg-[#f7eded] text-[#af4b4b]"}`}>{salaryHasMoney ? "Available" : "Unavailable"}</span>
            </MetricCard>
            </div>
          </div>
        </section>

        <section className="z-[1] mb-5 flex w-[calc(100%-16px)] max-w-[1400px] flex-col gap-4 rounded-[32px] border border-[#e4e4e4] bg-white px-2 pb-5 pt-4 sm:w-[calc(100%-40px)] sm:px-4">
          <div className="flex w-full flex-col gap-4 xl:flex-row xl:items-start">
            <section className="flex min-w-0 flex-1 flex-col gap-5 px-3 pb-4 pt-[14px] sm:px-5 xl:h-[460px]">
              <div className="flex w-full flex-wrap items-center justify-between gap-4">
                <div className="flex flex-col gap-[17px]">
                  <h2 className="text-base font-normal leading-none">Salary Allocation &amp; Split Cash Flow</h2>
                  <div className="flex items-baseline gap-2.5">
                    <p className="text-[32px] font-medium leading-none">{formatNaira(Number(cashFlow?.payInsThisMonthKobo ?? 0) / 100)}</p>
                    {typeof cashFlow?.changePercent === "number"
                      ? <><p className={`text-xs ${cashFlow.changePercent < 0 ? "text-[#af4b4b]" : "text-[#11b01e]"}`}>{cashFlow.changePercent >= 0 ? "+" : ""}{cashFlow.changePercent}%</p><p className="text-xs text-[#555653]">from last month</p></>
                      : <p className="text-xs text-[#555653]">paid in this month</p>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-6">
                  <div className="flex gap-[18px] text-sm">
                    <span className="flex items-center gap-2"><i className="size-[7px] rounded-full bg-[#33a7f5]" />Wallets</span>
                    <span className="flex items-center gap-2"><i className="size-[7px] rounded-full bg-[#171918]" />Beneficiaries</span>
                  </div>
                  {cashFlow && <p className="flex h-10 items-center rounded-xl border border-[#e4e4e4] bg-[#faf9f6] px-4 text-sm">{monthLabel(cashFlow.months[0].month)} - {monthLabel(cashFlow.months[cashFlow.months.length - 1].month)}</p>}
                </div>
              </div>
              <CashFlowChart months={cashFlow?.months ?? []} />
            </section>

            <section className="flex w-full shrink-0 flex-col gap-4 rounded-3xl border border-[#e4e4e4] bg-[#f9f9f9] p-2 xl:h-[460px] xl:w-[420px]">
              <div className="flex w-full items-center justify-between px-5 pt-3">
                <h2 className="text-lg font-normal leading-none">Salary Partition</h2>
                <button type="button" onClick={() => (setupComplete ? router.push("/rules") : openSetup())} className="flex items-center gap-2 text-base leading-none text-[#33a7f5]">See rules<Icon name="arrow-right-blue-18" size={18} /></button>
              </div>
              <div className="flex w-full flex-1 flex-col justify-end gap-[49px] rounded-[20px] border border-[#e4e4e4] bg-white p-5">
                <div className="flex h-[220px] w-full items-center justify-center">
                  <PartitionGauge walletShare={monthlySalary > 0 ? walletBalance / monthlySalary : 0} beneficiaryShare={monthlySalary > 0 ? beneficiaryBalance / monthlySalary : 0} remaining={money(monthlySalary - walletBalance - beneficiaryBalance)} remainingPercent={setupComplete ? formatPercent(remainingPercent) : "0%"} />
                </div>
                <div className="flex w-full items-start gap-7">
                  {[{ label: "Wallets", amount: walletBalance, color: "#33a7f5" }, { label: "Beneficiaries", amount: beneficiaryBalance, color: "#171918" }].map((item) => (
                    <button key={item.label} type="button" onClick={openSetup} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                      <i className="h-[38px] w-1 shrink-0 rounded-sm" style={{ backgroundColor: item.color }} />
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="truncate text-lg font-medium leading-none">{money(item.amount)}</span>
                        <span className="text-xs leading-none text-[#555653]">{item.label}</span>
                      </span>
                      <Icon name="arrow-right-16" size={16} />
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>

          <div className="flex w-full flex-col gap-4 xl:flex-row xl:items-start">
            <section className="flex min-w-0 flex-1 flex-col gap-2.5 rounded-3xl border border-[#e4e4e4] bg-[#f9f9f9] p-2 xl:min-h-[255px]">
              <div className="flex min-h-[41px] w-full flex-wrap items-center gap-3 px-4">
                <h2 className="min-w-0 flex-1 whitespace-nowrap text-lg font-normal leading-none">Recent Activity &amp; Splits</h2>
                <label className="flex h-10 w-[146px] items-center gap-3 rounded-xl border border-[#e4e4e4] px-[14px]">
                  <Icon name="search-normal" size={20} />
                  <input aria-label="Search activity" placeholder="Search" value={activitySearch} onChange={(event) => setActivitySearch(event.target.value)} className="min-w-0 flex-1 bg-transparent text-sm leading-5 text-[#171918] outline-none placeholder:text-[#60635f]" />
                </label>
                <div role="tablist" aria-label="Activity filter" className="flex h-10 items-center rounded-xl border border-[#e4e4e4] bg-[#e4e4e445] p-0.5">
                  {ACTIVITY_FILTERS.map((filter) => <button key={filter.id} type="button" role="tab" aria-selected={activityFilter === filter.id} onClick={() => setActivityFilter(filter.id)} className={`flex h-full items-center justify-center rounded-[10px] px-2 text-sm text-black ${activityFilter === filter.id ? "bg-white" : ""}`}>{filter.label}</button>)}
                </div>
              </div>
              <div className="w-full overflow-x-auto rounded-[20px] border border-[#e4e4e4] bg-white">
                <div className="min-w-[720px]">
                  <div className="flex h-[46px] items-center gap-7 border-b border-[#e4e4e4] px-[14px] text-xs text-[#555653]">
                    <i className="size-[14px] shrink-0 rounded-[3px] border border-[#e4e4e4] bg-white" />
                    <p className="w-[253px] shrink-0 text-[13px]">Destination / Rule</p>
                    <p className="w-[117px] shrink-0">Category</p>
                    <p className="w-[94px] shrink-0">Date</p>
                    <p className="w-[95px] shrink-0">Status</p>
                    <p className="min-w-0 flex-1">Amount</p>
                  </div>
                  {hasSplits && splitRows.length ? splitRows.slice(0, 8).map((row) => (
                    <div key={row.id} className="flex h-[50px] items-center gap-7 border-b border-[#e4e4e4] px-[14px] text-sm">
                      <i className="size-[14px] shrink-0 rounded-[3px] border border-[#e4e4e4] bg-white" />
                      <div className="flex w-[253px] shrink-0 items-center gap-[14px]">
                        <span className="flex size-5 shrink-0 items-center justify-center rounded-[3px] bg-[#33a7f50d]"><Icon name="split-icon" size={14} /></span>
                        <p className="truncate">{row.ruleName} · {row.destinationName}</p>
                      </div>
                      <div className="w-[117px] shrink-0"><span className="inline-block max-w-full truncate rounded-lg border border-[#e4e4e4] bg-[#f9f9f9] px-3 py-[5px] leading-none text-black">{row.category}</span></div>
                      <p className="w-[94px] shrink-0 whitespace-nowrap">{shortDate(row.date)}</p>
                      <div className="w-[95px] shrink-0"><span title={row.reason ? SKIP_REASONS[row.reason] ?? row.reason : undefined} className={`rounded-[20px] px-1.5 py-1 text-xs font-medium leading-[1.4] ${SPLIT_STATUS[row.status].className}`}>{SPLIT_STATUS[row.status].label}</span></div>
                      <p className={`min-w-0 flex-1 font-medium ${row.status === "completed" || row.status === "pending" ? "text-[#33a7f5]" : "text-[#7c7c7c]"}`}>{row.status === "skipped" ? "–" : `${row.destinationType === "wallet" ? "+" : "-"}${formatKobo(row.amountKobo)}`}</p>
                    </div>
                  )) : !hasSplits && activityRows.length ? activityRows.map((row) => (
                    <div key={row.ruleName} className="flex h-[50px] items-center gap-7 border-b border-[#e4e4e4] px-[14px] text-sm">
                      <i className="size-[14px] shrink-0 rounded-[3px] border border-[#e4e4e4] bg-white" />
                      <div className="flex w-[253px] shrink-0 items-center gap-[14px]">
                        <span className="flex size-5 shrink-0 items-center justify-center rounded-[3px] bg-[#33a7f50d]"><Icon name="split-icon" size={14} /></span>
                        <p className="truncate">{row.ruleName}</p>
                      </div>
                      <div className="w-[117px] shrink-0"><span className="inline-block max-w-full truncate rounded-lg border border-[#e4e4e4] bg-[#f9f9f9] px-3 py-[5px] leading-none text-black">{(row.destinationType === "wallet" ? wallet?.category : recipient?.category) ?? "Other"}</span></div>
                      <p className="w-[94px] shrink-0 whitespace-nowrap">{payday ? shortDate(payday) : "–"}</p>
                      <div className="w-[95px] shrink-0"><span className="rounded-[20px] bg-[#f9f9f9] px-1.5 py-1 text-xs font-medium leading-[1.4] text-[#555653]">Scheduled</span></div>
                      <p className="min-w-0 flex-1 font-medium text-[#33a7f5]">{row.destinationType === "wallet" ? "+" : "-"}{formatNaira(ruleValue)}</p>
                      <button type="button" aria-label={`Open ${row.ruleName}`} onClick={openSetup}><Icon name="arrow-right" size={18} /></button>
                    </div>
                  )) : (
                    <div className="flex h-[139px] flex-col items-center justify-center gap-1.5 border-b border-[#e4e4e4] px-[14px] text-center text-black">
                      <p className="text-xl font-medium leading-none">No activity yet</p>
                      <p className="text-[15px] leading-none">Activities will be displayed here.</p>
                    </div>
                  )}
                </div>
              </div>
              <div className="flex w-full items-center justify-between px-2.5 py-1.5 text-sm">
                <p className="text-[#7c7c7c]">{splitMessage || (hasSplits ? `Showing ${Math.min(8, splitRows.length)} of ${allSplitItems.length} activity entries` : `Showing ${activityRows.length} of ${rule ? 1 : 0} activity entries`)}</p>
                {salaryHasMoney && <button type="button" onClick={runSplit} disabled={splitting} className="rounded-lg border border-[#e4e4e4] bg-white px-3 py-1.5 text-black disabled:opacity-60">{splitting ? "Splitting..." : "Run split now"}</button>}
                <a href="#" className="flex items-center text-[#33a7f5]">View Full Ledger<Icon name="arrow-right-blue-18" size={18} /></a>
              </div>
            </section>

            <section className="flex w-full shrink-0 flex-col gap-4 rounded-3xl border border-[#e4e4e4] bg-[#f9f9f9] p-2 xl:h-[255px] xl:w-[420px]">
              <div className="flex w-full items-center justify-between px-5 pt-3">
                <h2 className="text-lg font-normal leading-none">Wallets</h2>
                <button type="button" aria-label="Open wallets" onClick={openSetup}><Icon name="arrow-right" size={18} /></button>
              </div>
              {wallet ? (
                <div className="flex h-[115px] w-full items-center justify-between gap-3 rounded-[22px] px-4 pb-[60px] pt-4 shadow-[-1px_-2px_62.4px_0_#0000000d]" style={{ backgroundImage: `linear-gradient(to bottom, ${walletAccent.tint}, ${walletAccent.tint}00)` }}>
                  <div className="flex min-w-0 items-center gap-[9px]">
                    <span className="flex size-[39px] shrink-0 items-center justify-center rounded-[5.85px]" style={{ backgroundColor: walletAccent.solid }}><Icon name={walletIcon} size={27} /></span>
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="truncate text-sm font-medium leading-none text-black">{wallet.walletName}</span>
                      <span className="text-xs leading-none text-[#555653]">{wallet.category}</span>
                    </span>
                  </div>
                  <p className="shrink-0 text-lg leading-none">{formatKobo(accounts?.wallets[0]?.balanceKobo)}</p>
                </div>
              ) : (
                <div className="flex h-[189px] w-full flex-col items-center justify-center">
                  <div className="flex w-[270px] max-w-full flex-col items-center gap-3 text-center text-black">
                    <div className="flex flex-col gap-1.5">
                      <p className="text-xl font-medium leading-none">No wallet yet</p>
                      <p className="text-[15px] leading-tight">You have no wallet to display yet. Create a wallet</p>
                    </div>
                    <button type="button" onClick={openSetup} className="rounded-lg bg-[#33a7f5] px-2.5 py-1.5 text-sm font-medium leading-none text-white transition-colors hover:bg-[#1f97e8]">Create Wallet</button>
                  </div>
                </div>
              )}
            </section>
          </div>
        </section>
      </>}

      {modalOpen && !loading && <SetupChecklistModal initialSetup={setup} onClose={closeModal} onStateChange={setSetup} />}
      {accountOpen && <AccountDetailsModal account={collectionAccount} onOpened={setCollectionAccount} onClose={() => setAccountOpen(false)} />}
    </main>
  );
}
