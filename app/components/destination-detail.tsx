"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { DestinationPage, Field, Modal, ModalActions, StatusPill, api, fieldClass, formatDate, formatKobo, ruleValue, type RuleSummary } from "@/app/components/destination-ui";

type HistoryRow = { id: string; reference: string; description: string; date: string; status: string; amountKobo: string };
type Detail = {
  id: string; name?: string; accountName?: string; bankName?: string; category: string; narration?: string;
  accountNumber?: string | null; maskedAccountNumber?: string; balanceKobo?: string; targetKobo?: string | null; totalPaidKobo?: string;
  rule: RuleSummary | null; history: HistoryRow[];
};

function MoveMoney({ walletId, balanceKobo, onClose, onMoved }: { walletId: string; balanceKobo: string; onClose: () => void; onMoved: () => void }) {
  const [amount, setAmount] = useState("");
  // One id per opened dialog: pressing the button twice moves the money once.
  const [requestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/api/wallets/${walletId}/withdraw`, "POST", { amount: Number(amount), requestId });
      onMoved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }
  return (
    <Modal title="Move to salary account" onClose={onClose} busy={busy}>
      <form onSubmit={submit}>
        <div className="p-6"><Field label={`Amount (₦) — ${formatKobo(balanceKobo)} available`}><input required inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ""))} placeholder="e.g 50000" className={fieldClass} /></Field></div>
        <ModalActions busy={busy} error={error} submitLabel="Move money" onCancel={onClose} />
      </form>
    </Modal>
  );
}

export default function DestinationDetail({ kind }: { kind: "wallet" | "beneficiary" }) {
  const { id } = useParams<{ id: string }>();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [moving, setMoving] = useState(false);
  const [copied, setCopied] = useState(false);
  const listHref = kind === "wallet" ? "/destinations" : "/destinations?tab=beneficiary";

  const load = useCallback(async () => {
    try {
      setDetail(await api(kind === "wallet" ? `/api/wallets/${id}` : `/api/beneficiaries/${id}`));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not load this destination.");
    }
  }, [kind, id]);
  useEffect(() => {
    const task = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(task);
  }, [load]);

  const title = detail?.name ?? detail?.accountName ?? "";
  const percent = detail?.targetKobo ? Math.min(100, Math.floor((Number(detail.balanceKobo) / Number(detail.targetKobo)) * 100)) : null;

  return (
    <DestinationPage crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Destinations", href: listHref }, { label: title || "..." }]}>
      <div className="flex items-center gap-3 px-2 pt-1">
        <Link href={listHref} aria-label="Back to destinations" className="text-xl leading-none">←</Link>
        <h2 className="text-lg font-medium">{title}</h2>
      </div>
      {error && <p role="alert" className="rounded-xl bg-[#f7eded] px-4 py-3 text-sm text-[#af4b4b]">{error}</p>}
      {detail && (
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start">
          <aside className="flex w-full shrink-0 flex-col gap-2 rounded-3xl border border-[#e4e4e4] bg-[#f9f9f9] p-2 xl:w-[420px]">
            <div className="flex flex-col gap-4 rounded-[20px] bg-gradient-to-b from-[#eaf6ff] to-transparent p-5">
              <p className="text-base">{kind === "wallet" ? "Wallet Balance" : "Total Allocated"}</p>
              <div>
                <p className="text-[34px] font-medium leading-tight">{formatKobo(kind === "wallet" ? detail.balanceKobo : detail.totalPaidKobo)}</p>
                <p className="text-sm text-[#555653]">{kind === "wallet" ? (detail.targetKobo ? `${percent}% of ${formatKobo(detail.targetKobo)} target` : "No target set") : "Cumulative salary split"}</p>
              </div>
              {kind === "wallet" && BigInt(detail.balanceKobo ?? "0") > BigInt(0) && <button type="button" onClick={() => setMoving(true)} className="h-10 rounded-xl border border-[#33a7f5] bg-white text-sm text-[#33a7f5]">Move to salary account</button>}
            </div>
            <p className="px-5 pt-2 text-lg">Linked Rule</p>
            <div className="flex flex-col gap-2 rounded-[20px] border border-[#e4e4e4] bg-white p-4">
              <p className="text-sm text-[#555653]">Allocation Method &amp; Value</p>
              <p className="text-lg font-semibold">{ruleValue(detail.rule)}{detail.rule && !detail.rule.active ? " (paused)" : ""}</p>
              <p className="text-sm text-[#7c7c7c]">{detail.rule ? `Last Modified: ${formatDate(detail.rule.updatedAt)}` : "No split rule sends money here yet."}</p>
            </div>
            {kind === "beneficiary" && (
              <div className="flex flex-col gap-3 rounded-[20px] border border-[#e4e4e4] bg-white p-4 text-sm">
                <div>
                  <p className="text-[#7c7c7c]">Account Number:</p>
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[32px] font-medium leading-tight">{detail.accountNumber ?? detail.maskedAccountNumber}</p>
                    {detail.accountNumber && <button type="button" onClick={() => { void navigator.clipboard.writeText(detail.accountNumber ?? "").then(() => setCopied(true)); }} className="rounded-lg border border-[#e4e4e4] px-3 py-1.5 text-sm">{copied ? "Copied" : "Copy"}</button>}
                  </div>
                  {!detail.accountNumber && <p className="text-[#af4b4b]">Edit this beneficiary and re-enter the account number so it can be paid.</p>}
                </div>
                <div><p className="text-[#7c7c7c]">Account Name:</p><p className="font-medium">{detail.accountName}</p></div>
                <div><p className="text-[#7c7c7c]">Bank Name:</p><p className="font-medium">{detail.bankName}</p></div>
                <div><p className="text-[#7c7c7c]">Category</p><p className="font-medium">{detail.category}</p></div>
                {detail.narration && <div><p className="text-[#7c7c7c]">Narration:</p><p className="font-medium">{detail.narration}</p></div>}
              </div>
            )}
          </aside>
          <section className="flex min-w-0 flex-1 flex-col gap-2.5 rounded-3xl border border-[#e4e4e4] bg-[#f9f9f9] p-2">
            <h3 className="px-4 py-2 text-lg font-normal">{kind === "wallet" ? "Wallet History" : "Transfer History"}</h3>
            <div className="overflow-x-auto rounded-[20px] border border-[#e4e4e4] bg-white">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-xs text-[#555653]"><tr className="h-[46px] border-b border-[#e4e4e4]"><th className="px-[14px] font-normal">Reference</th><th className="font-normal">Description</th><th className="font-normal">Date</th><th className="font-normal">Status</th><th className="px-[14px] font-normal">Amount</th></tr></thead>
                <tbody>
                  {detail.history.map((row) => (
                    <tr key={row.id} className="h-[50px] border-b border-[#e4e4e4] last:border-b-0">
                      <td className="px-[14px]">{row.reference}</td>
                      <td className="max-w-[220px] truncate">{row.description}</td>
                      <td className="whitespace-nowrap">{formatDate(row.date)}</td>
                      <td><StatusPill status={row.status} /></td>
                      <td className={`px-[14px] font-medium ${row.amountKobo.startsWith("-") ? "text-[#e5484d]" : "text-[#11b01e]"}`}>{row.amountKobo.startsWith("-") ? "-" : "+"}{formatKobo(row.amountKobo.replace("-", ""))}</td>
                    </tr>
                  ))}
                  {!detail.history.length && <tr><td colSpan={5} className="h-[139px] text-center text-[15px] text-[#555653]">Nothing yet. Splits that send money here will show up.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
      {moving && detail && <MoveMoney walletId={detail.id} balanceKobo={detail.balanceKobo ?? "0"} onClose={() => setMoving(false)} onMoved={() => { setMoving(false); void load(); }} />}
    </DestinationPage>
  );
}
