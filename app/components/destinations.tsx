"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@/app/components/app-header";
import { BeneficiaryForm, ConfirmRemove, WalletForm } from "@/app/components/destination-forms";
import { ACCENTS, DestinationPage, api, formatDate, formatKobo, ruleValue, type BeneficiarySummary, type WalletSummary } from "@/app/components/destination-ui";

type Dialog =
  | { kind: "wallet"; wallet?: WalletSummary }
  | { kind: "beneficiary"; beneficiary?: BeneficiarySummary }
  | { kind: "remove"; name: string; url: string };
type Filter = "all" | "active" | "paused";

const EditIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" /><path d="M18.4 2.6a2 2 0 0 1 3 3L12 15l-4 1 1-4 9.4-9.4Z" /></svg>;
const TrashIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5" /></svg>;

export default function Destinations() {
  const router = useRouter();
  const tab = useSearchParams().get("tab") === "beneficiary" ? "beneficiary" : "wallet";
  const [data, setData] = useState<{ wallets: WalletSummary[]; beneficiaries: BeneficiarySummary[] } | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const load = useCallback(async () => {
    try {
      setData(await api("/api/destinations"));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not load your destinations.");
    }
  }, []);
  useEffect(() => {
    const task = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(task);
  }, [load]);

  const saved = (ruleFor?: string) => {
    if (ruleFor) return router.push(`/rules?new=${ruleFor}`);
    setDialog(null);
    void load();
  };
  const query = search.trim().toLowerCase();
  const beneficiaries = (data?.beneficiaries ?? []).filter((item) =>
    (filter === "all" || (filter === "active") === Boolean(item.rule?.active))
    && (!query || `${item.accountName} ${item.bankName} ${item.category}`.toLowerCase().includes(query)));
  const wallets = data?.wallets ?? [];

  return (
    <DestinationPage crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Destinations" }]}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div role="tablist" aria-label="Destination type" className="flex h-10 items-center rounded-xl border border-[#e4e4e4] bg-[#e4e4e445] p-0.5">
          {(["wallet", "beneficiary"] as const).map((item) => (
            <button key={item} type="button" role="tab" aria-selected={tab === item} onClick={() => router.replace(item === "wallet" ? "/destinations" : "/destinations?tab=beneficiary", { scroll: false })} className={`flex h-full items-center rounded-[10px] px-3 text-sm ${tab === item ? "bg-white font-medium text-black" : "text-[#7c7c7c]"}`}>{item === "wallet" ? "Wallet" : "Beneficiary"}</button>
          ))}
        </div>
        <button type="button" onClick={() => setDialog(tab === "wallet" ? { kind: "wallet" } : { kind: "beneficiary" })} className="flex h-10 items-center gap-2 rounded-xl bg-[#33a7f5] px-4 text-sm text-white transition-colors hover:bg-[#1f97e8]"><Icon name="add" size={16} />{tab === "wallet" ? "Create Wallet" : "Add beneficiary"}</button>
      </div>

      {error && <p role="alert" className="rounded-xl bg-[#f7eded] px-4 py-3 text-sm text-[#af4b4b]">{error}</p>}

      {tab === "wallet" ? (
        !data ? <p className="p-6 text-sm text-[#7c7c7c]">Loading...</p> : wallets.length ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {wallets.map((wallet) => {
              const percent = wallet.targetKobo ? Math.min(100, Math.floor((Number(wallet.balanceKobo) / Number(wallet.targetKobo)) * 100)) : null;
              return (
                <article key={wallet.id} className="flex flex-col gap-4 rounded-3xl border border-[#e4e4e4] bg-[#f9f9f9] p-5">
                  <div className="flex items-center gap-3">
                    <span className="flex size-[52px] shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: ACCENTS[wallet.accentColor] ?? ACCENTS.Blue }}><Icon name={wallet.category === "Travel" ? "airplane" : wallet.category === "Emergency" ? "health" : "wallet"} size={30} /></span>
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-base font-medium">{wallet.name}</h2>
                      <p className="text-sm text-[#7c7c7c]">{wallet.category}</p>
                    </div>
                    <p className="text-2xl font-medium">{formatKobo(wallet.balanceKobo)}</p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <div className="flex justify-between text-xs text-[#555653]"><span>{wallet.targetKobo ? `Target ${formatKobo(wallet.targetKobo)}` : "No target"}</span><span className="font-medium text-black">{percent === null ? "" : `${percent}%`}</span></div>
                    <div className="h-4 overflow-hidden rounded-full bg-[#e9e9e9]" role="progressbar" aria-label={`${wallet.name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? 0}><i className="block h-full rounded-full" style={{ width: `${percent ?? 0}%`, backgroundColor: ACCENTS[wallet.accentColor] ?? ACCENTS.Blue }} /></div>
                  </div>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <p className="text-[#7c7c7c]">Created: <span className="text-black">{formatDate(wallet.createdAt)}</span> · Rule: <span className="text-black">{ruleValue(wallet.rule)}</span></p>
                    <div className="flex items-center gap-3">
                      <Link href={`/destinations/wallets/${wallet.id}`} className="rounded-lg border border-[#e4e4e4] bg-white px-3 py-2 leading-none">View wallet</Link>
                      <button type="button" aria-label={`Edit ${wallet.name}`} onClick={() => setDialog({ kind: "wallet", wallet })}><EditIcon /></button>
                      <button type="button" aria-label={`Remove ${wallet.name}`} onClick={() => setDialog({ kind: "remove", name: wallet.name, url: `/api/wallets/${wallet.id}` })} className="text-[#e5484d]"><TrashIcon /></button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-3xl border border-[#e4e4e4] bg-[#f9f9f9] px-4 py-16 text-center">
            <p className="text-xl font-medium">No wallets yet</p>
            <p className="text-[15px] text-[#555653]">Create a wallet to set money aside from each salary.</p>
          </div>
        )
      ) : (
        <section className="flex flex-col gap-2.5 rounded-3xl border border-[#e4e4e4] bg-[#f9f9f9] p-2">
          <div className="flex min-h-[41px] flex-wrap items-center gap-3 px-4">
            <h2 className="min-w-0 flex-1 whitespace-nowrap text-lg font-normal">All Beneficiary</h2>
            <label className="flex h-10 w-[146px] items-center gap-3 rounded-xl border border-[#e4e4e4] px-[14px]">
              <Icon name="search-normal" size={20} />
              <input aria-label="Search beneficiaries" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#60635f]" />
            </label>
            <div role="tablist" aria-label="Beneficiary filter" className="flex h-10 items-center rounded-xl border border-[#e4e4e4] bg-[#e4e4e445] p-0.5">
              {(["all", "active", "paused"] as const).map((item) => <button key={item} type="button" role="tab" aria-selected={filter === item} onClick={() => setFilter(item)} className={`flex h-full items-center rounded-[10px] px-2 text-sm capitalize text-black ${filter === item ? "bg-white" : ""}`}>{item}</button>)}
            </div>
          </div>
          <div className="overflow-x-auto rounded-[20px] border border-[#e4e4e4] bg-white">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="text-xs text-[#555653]">
                <tr className="h-[46px] border-b border-[#e4e4e4]">
                  <th className="px-[14px] font-normal">Recipient / Entity</th><th className="font-normal">Bank Name</th><th className="font-normal">Account Number</th><th className="font-normal">Category</th><th className="font-normal">Split rule</th><th className="px-[14px] text-right font-normal">Action</th>
                </tr>
              </thead>
              <tbody>
                {beneficiaries.map((item) => (
                  <tr key={item.id} className="h-[50px] border-b border-[#e4e4e4] last:border-b-0">
                    <td className="px-[14px]">{item.accountName}</td>
                    <td>{item.bankName}</td>
                    <td>{item.maskedAccountNumber}{!item.payable && <span title="Saved before account numbers were stored. Edit and re-enter the account number so it can be paid." className="ml-2 rounded-[20px] bg-[#f7eded] px-1.5 py-1 text-xs font-medium text-[#af4b4b]">Re-enter</span>}</td>
                    <td><span className="rounded-lg border border-[#e4e4e4] bg-[#f9f9f9] px-3 py-[5px] leading-none">{item.category}</span></td>
                    <td className="font-medium">{ruleValue(item.rule)}{item.rule && !item.rule.active && <span className="ml-2 font-normal text-[#7c7c7c]">Paused</span>}</td>
                    <td className="px-[14px]">
                      <div className="flex items-center justify-end gap-3">
                        <Link href={`/destinations/beneficiaries/${item.id}`} aria-label={`View ${item.accountName}`}><Icon name="eye" size={18} /></Link>
                        <button type="button" aria-label={`Edit ${item.accountName}`} onClick={() => setDialog({ kind: "beneficiary", beneficiary: item })}><EditIcon /></button>
                        <button type="button" aria-label={`Remove ${item.accountName}`} onClick={() => setDialog({ kind: "remove", name: item.accountName, url: `/api/beneficiaries/${item.id}` })} className="text-[#e5484d]"><TrashIcon /></button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!beneficiaries.length && <tr><td colSpan={6} className="h-[139px] text-center text-[15px] text-[#555653]">{!data ? "Loading..." : data.beneficiaries.length ? "No beneficiary matches." : "No beneficiaries yet. Add someone you pay from each salary."}</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="px-2.5 py-1.5 text-sm text-[#7c7c7c]">Showing {beneficiaries.length} of {data?.beneficiaries.length ?? 0} beneficiaries</p>
        </section>
      )}

      {dialog?.kind === "wallet" && <WalletForm wallet={dialog.wallet} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog?.kind === "beneficiary" && <BeneficiaryForm beneficiary={dialog.beneficiary} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog?.kind === "remove" && <ConfirmRemove name={dialog.name} url={dialog.url} onClose={() => setDialog(null)} onRemoved={() => saved()} />}
    </DestinationPage>
  );
}
