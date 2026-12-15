"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/app/components/app-header";
import { DestinationPage, Modal, StatusPill, api, formatKobo } from "@/app/components/destination-ui";

type Transaction = {
  id: string; reference: string; type: string; description: string; date: string; status: string; amountKobo: string; direction: "in" | "out" | "internal";
  counterparty: string; reason: string | null; transferReference: string | null; providerReference: string | null; trigger: string | null;
};
type Detail = Transaction & { entries: { account: string; amountKobo: string }[] };
type Page = { transactions: Transaction[]; total: number; page: number; pageSize: number };

const TYPES = [["all", "All"], ["pay_in", "Pay-ins"], ["wallet", "Wallets"], ["transfer", "Transfers"]] as const;
const STATUSES = [["all", "All statuses"], ["completed", "Success"], ["pending", "Processing"], ["failed", "Failed"], ["reversed", "Returned"]] as const;
const control = "h-10 rounded-xl border border-[#e4e4e4] bg-white px-3 text-sm outline-none focus:border-[#33a7f5]";
const dateTime = (value: string) => new Date(value).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

function Amount({ transaction, className = "" }: { transaction: Pick<Transaction, "amountKobo" | "direction">; className?: string }) {
  const color = transaction.direction === "in" ? "text-[#11b01e]" : transaction.direction === "out" ? "text-[#e5484d]" : "";
  return <span className={`font-medium ${color} ${className}`}>{transaction.direction === "in" ? "+" : transaction.direction === "out" ? "-" : ""}{formatKobo(transaction.amountKobo.replace("-", ""))}</span>;
}

function TransactionDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    api<Detail>(`/api/transactions/${id}`).then((loaded) => { if (current) setDetail(loaded); }).catch((cause) => { if (current) setError(cause instanceof Error ? cause.message : "We could not load this transaction."); });
    return () => { current = false; };
  }, [id]);
  const facts: [string, string | null | undefined][] = detail ? [
    ["Reference", detail.reference], ["Date", dateTime(detail.date)], ["Type", detail.type], [detail.direction === "in" ? "From" : "To", detail.counterparty],
    ["Description", detail.description], ["Started by", detail.trigger ? (detail.trigger === "manual" ? "Manual split" : "Automatic split on pay-in") : null],
    ["Bank transfer reference", detail.transferReference ?? detail.providerReference], ["Note", detail.reason],
  ] : [];
  return (
    <Modal title="Transaction Details" onClose={onClose} busy={false}>
      <div className="flex flex-col gap-5 p-6">
        {error && <p role="alert" className="rounded-xl bg-[#f7eded] px-4 py-3 text-sm text-[#af4b4b]">{error}</p>}
        {!detail && !error && <p className="py-10 text-center text-sm text-[#555653]">Loading...</p>}
        {detail && (
          <>
            <div className="flex flex-col items-center gap-2 rounded-[20px] bg-gradient-to-b from-[#eaf6ff] to-transparent p-5">
              <Amount transaction={detail} className="text-[34px] leading-tight" />
              <StatusPill status={detail.status} />
            </div>
            <dl className="text-sm">
              {facts.filter(([, value]) => value).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-6 border-b border-[#e4e4e4] py-3 last:border-b-0"><dt className="shrink-0 text-[#555653]">{label}</dt><dd className="break-words text-right font-medium">{value}</dd></div>
              ))}
            </dl>
            <div className="rounded-[20px] border border-[#e4e4e4] bg-[#f9f9f9] p-4 text-sm">
              <p className="pb-2 text-[#555653]">Ledger record</p>
              {detail.entries.map((entry, index) => (
                <div key={index} className="flex justify-between gap-6 py-1"><span>{entry.account}</span><span className="font-medium">{entry.amountKobo.startsWith("-") ? "-" : "+"}{formatKobo(entry.amountKobo.replace("-", ""))}</span></div>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="flex gap-3 border-t border-[#e9eaeb] p-6">
        <button type="button" onClick={onClose} className="h-[60px] flex-1 rounded-xl border border-[#d5d7da] text-base font-medium">Close</button>
        {detail && <a href={`/api/transactions/${detail.id}/receipt`} target="_blank" rel="noopener" className="flex h-[60px] flex-1 items-center justify-center rounded-xl bg-[#33a7f5] text-base font-medium text-white transition-colors hover:bg-[#1f97e8]">View receipt</a>}
      </div>
    </Modal>
  );
}

export default function Transactions() {
  const [filters, setFilters] = useState({ type: "all", status: "all", q: "", from: "", to: "", page: 1 });
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const set = (change: Partial<typeof filters>) => { setLoading(true); setFilters((current) => ({ ...current, page: 1, ...change })); };
  const period = new URLSearchParams(Object.entries({ from: filters.from, to: filters.to }).filter(([, value]) => value)).toString();

  useEffect(() => {
    let current = true;
    // Waits for typing to pause before searching.
    const task = window.setTimeout(() => {
      const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value && value !== "all").map(([key, value]) => [key, String(value)]));
      api<Page>(`/api/transactions?${query}`)
        .then((loaded) => { if (current) { setData(loaded); setError(""); } })
        .catch((cause) => { if (current) setError(cause instanceof Error ? cause.message : "We could not load your transactions."); })
        .finally(() => { if (current) setLoading(false); });
    }, 250);
    return () => { current = false; window.clearTimeout(task); };
  }, [filters]);

  const rows = data?.transactions ?? [];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filtered = filters.type !== "all" || filters.status !== "all" || filters.q || filters.from || filters.to;

  return (
    <DestinationPage title="Transactions" active="Transactions" crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Transactions" }]}
      action={<a href={`/api/transactions/statement${period ? `?${period}` : ""}`} download className="flex h-10 items-center gap-2 rounded-xl border border-[#33a7f5] bg-white px-4 text-sm text-[#33a7f5]">Download statement</a>}>
      {error && <p role="alert" className="rounded-xl bg-[#f7eded] px-4 py-3 text-sm text-[#af4b4b]">{error}</p>}
      <section className="flex flex-col gap-2.5 rounded-3xl border border-[#e4e4e4] bg-[#f9f9f9] p-2">
        <div className="flex flex-wrap items-center gap-3 px-2 pt-1">
          <h2 className="min-w-0 flex-1 whitespace-nowrap px-2 text-lg font-normal">All Transactions</h2>
          <label className="flex h-10 w-full items-center gap-2 rounded-xl border border-[#e4e4e4] bg-white px-3 sm:w-[240px]">
            <Icon name="search" size={16} />
            <input aria-label="Search transactions" placeholder="Search name or reference" value={filters.q} onChange={(event) => set({ q: event.target.value })} className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#60635f]" />
          </label>
          <div role="tablist" aria-label="Transaction type" className="flex h-10 items-center rounded-xl border border-[#e4e4e4] bg-[#e4e4e445] p-1">
            {TYPES.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={filters.type === id} onClick={() => set({ type: id })} className={`flex h-full items-center rounded-[10px] px-2.5 text-sm text-black ${filters.type === id ? "bg-white" : ""}`}>{label}</button>)}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 px-2 text-sm text-[#555653]">
          <select aria-label="Status" value={filters.status} onChange={(event) => set({ status: event.target.value })} className={control}>{STATUSES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
          <label className="flex items-center gap-2">From<input type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => set({ from: event.target.value })} className={control} /></label>
          <label className="flex items-center gap-2">To<input type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => set({ to: event.target.value })} className={control} /></label>
          {filtered && <button type="button" onClick={() => set({ type: "all", status: "all", q: "", from: "", to: "" })} className="text-[#33a7f5]">Clear filters</button>}
        </div>
        <div className="overflow-x-auto rounded-[20px] border border-[#e4e4e4] bg-white">
          <table className="w-full min-w-[900px] text-left text-sm" aria-busy={loading}>
            <thead className="text-xs text-[#555653]">
              <tr className="h-[46px] border-b border-[#e4e4e4]"><th className="px-[14px] font-normal">Reference</th><th className="font-normal">Type</th><th className="font-normal">Description</th><th className="font-normal">From / To</th><th className="font-normal">Date</th><th className="font-normal">Status</th><th className="px-[14px] text-right font-normal">Amount</th></tr>
            </thead>
            <tbody className={loading && data ? "opacity-50" : ""}>
              {rows.map((row) => (
                <tr key={row.id} tabIndex={0} role="button" aria-label={`${row.type} ${row.reference}, open details`} onClick={() => setOpen(row.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpen(row.id); } }} className="h-[54px] cursor-pointer border-b border-[#e4e4e4] outline-none last:border-b-0 hover:bg-[#f9f9f9] focus-visible:bg-[#eaf6ff]">
                  <td className="whitespace-nowrap px-[14px] font-medium">{row.reference}</td>
                  <td className="whitespace-nowrap"><span className="rounded-lg border border-[#e4e4e4] bg-[#f9f9f9] px-2 py-[3px] text-xs leading-none text-[#555653]">{row.type}</span></td>
                  <td className="max-w-[220px] truncate pr-3">{row.description}</td>
                  <td className="max-w-[260px] truncate pr-3 text-[#555653]">{row.counterparty}</td>
                  <td className="whitespace-nowrap pr-3">{dateTime(row.date)}</td>
                  <td><StatusPill status={row.status} /></td>
                  <td className="whitespace-nowrap px-[14px] text-right"><Amount transaction={row} /></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={7} className="h-[180px] text-center text-[15px] text-[#555653]">{!data && !error ? "Loading..." : filtered ? "No transactions match these filters." : "No transactions yet. Your pay-ins, splits and transfers will show up here."}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-2.5 py-1.5 text-sm text-[#7c7c7c]">
          <p>{data ? `Showing ${rows.length ? (data.page - 1) * data.pageSize + 1 : 0}–${(data.page - 1) * data.pageSize + rows.length} of ${data.total} transactions` : ""}</p>
          <div className="flex items-center gap-3">
            <button type="button" disabled={loading || filters.page <= 1} onClick={() => set({ page: filters.page - 1 })} className="rounded-lg border border-[#e4e4e4] bg-white px-3 py-2 leading-none text-black disabled:opacity-40">Previous</button>
            <span>Page {filters.page} of {pages}</span>
            <button type="button" disabled={loading || filters.page >= pages} onClick={() => set({ page: filters.page + 1 })} className="rounded-lg border border-[#e4e4e4] bg-white px-3 py-2 leading-none text-black disabled:opacity-40">Next</button>
          </div>
        </div>
      </section>
      {open && <TransactionDetail id={open} onClose={() => setOpen(null)} />}
    </DestinationPage>
  );
}
