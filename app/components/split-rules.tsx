"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@/app/components/app-header";
import { ConfirmRemove } from "@/app/components/destination-forms";
import { DestinationPage, Field, Modal, ModalActions, api, fieldClass, formatDate, formatKobo, ruleValue, type BeneficiarySummary, type WalletSummary } from "@/app/components/destination-ui";

type Rule = {
  id: string; name: string; method: "fixed_amount" | "percentage"; amountKobo: string | null; percentBps: number | null; active: boolean; updatedAt: string;
  destinationType: "wallet" | "beneficiary"; destinationId: string; destinationName: string; category: string;
};
type RulesResponse = { rules: Rule[]; activePercentBps: number; activeFixedKobo: string };
type Destinations = { wallets: WalletSummary[]; beneficiaries: BeneficiarySummary[] };
type Dialog = { kind: "form"; rule?: Rule; preset?: { type: "wallet" | "beneficiary"; id: string } } | { kind: "remove"; rule: Rule };

const segment = (selected: boolean) => `flex h-full flex-1 items-center justify-center rounded-[10px] px-3 text-sm ${selected ? "bg-white font-medium text-black" : "text-[#7c7c7c]"}`;

function RuleForm({ rule, preset, destinations, onClose, onSaved }: { rule?: Rule; preset?: { type: "wallet" | "beneficiary"; id: string }; destinations: Destinations; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(rule?.name ?? "");
  const [destinationType, setDestinationType] = useState<"wallet" | "beneficiary">(rule?.destinationType ?? preset?.type ?? (destinations.wallets.length || !destinations.beneficiaries.length ? "wallet" : "beneficiary"));
  const [destinationId, setDestinationId] = useState(rule?.destinationId ?? preset?.id ?? "");
  const [method, setMethod] = useState<"fixed_amount" | "percentage">(rule?.method ?? "percentage");
  const [value, setValue] = useState(rule ? String(rule.method === "percentage" ? (rule.percentBps ?? 0) / 100 : Number(rule.amountKobo) / 100) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = destinationType === "wallet"
    ? destinations.wallets.map((wallet) => ({ id: wallet.id, label: wallet.name }))
    : destinations.beneficiaries.map((beneficiary) => ({ id: beneficiary.id, label: `${beneficiary.accountName} · ${beneficiary.bankName} ${beneficiary.maskedAccountNumber}` }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(rule ? `/api/rules/${rule.id}` : "/api/rules", rule ? "PATCH" : "POST", { name, destinationType, destinationId, method, value: Number(value) });
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  return (
    <Modal title={rule ? "Edit Split Rule" : "Create Split Rule"} onClose={onClose} busy={busy}>
      <form onSubmit={submit}>
        <div className="grid gap-5 p-6 sm:grid-cols-2">
          <Field label="Rule Name *" className="sm:col-span-2"><input required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g Monthly rent" className={fieldClass} /></Field>
          <div className="flex flex-col gap-2 text-sm font-medium text-[#414651]">
            Destination Type
            <div role="radiogroup" aria-label="Destination type" className="flex h-[60px] items-center rounded-xl border border-[#e4e4e4] bg-[#e4e4e445] p-1">
              {(["wallet", "beneficiary"] as const).map((item) => <button key={item} type="button" role="radio" aria-checked={destinationType === item} onClick={() => { setDestinationType(item); setDestinationId(""); }} className={`${segment(destinationType === item)} capitalize`}>{item}</button>)}
            </div>
          </div>
          <Field label="Destination *">
            <select required value={destinationId} onChange={(event) => setDestinationId(event.target.value)} className={fieldClass}>
              <option value="" disabled>{options.length ? "Choose one" : `No ${destinationType} yet`}</option>
              {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </Field>
          <div className="flex flex-col gap-2 text-sm font-medium text-[#414651]">
            Allocation Method
            <div role="radiogroup" aria-label="Allocation method" className="flex h-[60px] items-center rounded-xl border border-[#e4e4e4] bg-[#e4e4e445] p-1">
              <button type="button" role="radio" aria-checked={method === "percentage"} onClick={() => setMethod("percentage")} className={segment(method === "percentage")}>Percentage</button>
              <button type="button" role="radio" aria-checked={method === "fixed_amount"} onClick={() => setMethod("fixed_amount")} className={segment(method === "fixed_amount")}>Fixed amount</button>
            </div>
          </div>
          <Field label={method === "percentage" ? "Percentage of salary (%) *" : "Amount (₦) *"}><input required inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value.replace(/[^\d.]/g, ""))} placeholder={method === "percentage" ? "e.g 25" : "e.g 150000"} className={fieldClass} /></Field>
          <p className="text-sm text-[#7c7c7c] sm:col-span-2">{method === "percentage" ? "A share of each salary. If less than that is left when the rule runs, it takes what is left." : "Paid in full from each salary, or skipped if not enough is left when the rule runs."}</p>
        </div>
        <ModalActions busy={busy} error={error} submitLabel={rule ? "Save changes" : "Create Rule"} onCancel={onClose} />
      </form>
    </Modal>
  );
}

export default function SplitRules() {
  const router = useRouter();
  const preset = useSearchParams().get("new");
  const [data, setData] = useState<RulesResponse | null>(null);
  const [destinations, setDestinations] = useState<Destinations | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [rules, loaded] = await Promise.all([api<RulesResponse>("/api/rules"), api<Destinations>("/api/destinations")]);
      setData(rules);
      setDestinations(loaded);
      return loaded;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not load your rules.");
      return null;
    }
  }, []);
  useEffect(() => {
    const task = window.setTimeout(() => {
      void load().then((loaded) => {
        // Arriving from "Create Rule" on a new wallet or beneficiary opens the form pointed at it.
        const [type, id] = (preset ?? "").split(":");
        if (!loaded || (type !== "wallet" && type !== "beneficiary")) return;
        if ([...loaded.wallets, ...loaded.beneficiaries].some((item) => item.id === id)) setDialog({ kind: "form", preset: { type, id } });
        router.replace("/rules", { scroll: false });
      });
    }, 0);
    return () => window.clearTimeout(task);
    // Only on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function change(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
    }
    await load();
    setBusy(false);
  }
  const rules = data?.rules ?? [];
  const move = (index: number, by: number) => {
    const order = rules.map((rule) => rule.id);
    [order[index], order[index + by]] = [order[index + by], order[index]];
    void change(() => api("/api/rules/reorder", "POST", { order }));
  };
  const saved = () => { setDialog(null); void load(); };

  return (
    <DestinationPage title="Split Rules" active="Split Rules" crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Split Rules" }]}>
      <div className="grid gap-4 md:grid-cols-3">
        {[
          ["Active rules", data ? `${rules.filter((rule) => rule.active).length} of ${rules.length}` : "–", "Run top to bottom on every salary"],
          ["Percentage allocated", data ? `${data.activePercentBps / 100}%` : "–", data ? `${(10000 - data.activePercentBps) / 100}% not covered by a percentage rule` : ""],
          ["Fixed amounts", data ? formatKobo(data.activeFixedKobo) : "–", "Taken from each salary"],
        ].map(([label, value, note]) => (
          <div key={label} className="flex flex-col gap-3 rounded-3xl bg-gradient-to-b from-[#eaf6ff] to-transparent p-5">
            <p className="text-base">{label}</p>
            <p className="text-[34px] font-medium leading-tight">{value}</p>
            <p className="text-sm text-[#555653]">{note}</p>
          </div>
        ))}
      </div>

      {error && <p role="alert" className="rounded-xl bg-[#f7eded] px-4 py-3 text-sm text-[#af4b4b]">{error}</p>}

      <section className="flex flex-col gap-2.5 rounded-3xl border border-[#e4e4e4] bg-[#f9f9f9] p-2">
        <div className="flex min-h-[41px] flex-wrap items-center gap-3 px-4">
          <h2 className="min-w-0 flex-1 whitespace-nowrap text-lg font-normal">All Rules</h2>
          <button type="button" disabled={!destinations} onClick={() => setDialog({ kind: "form" })} className="flex h-10 items-center gap-2 rounded-xl bg-[#33a7f5] px-4 text-sm text-white transition-colors hover:bg-[#1f97e8] disabled:opacity-60"><Icon name="add" size={16} />Create Rule</button>
        </div>
        <div className="overflow-x-auto rounded-[20px] border border-[#e4e4e4] bg-white">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="text-xs text-[#555653]">
              <tr className="h-[46px] border-b border-[#e4e4e4]">
                <th className="px-[14px] font-normal">Order</th><th className="font-normal">Rule Name</th><th className="font-normal">Destination</th><th className="font-normal">Allocation</th><th className="font-normal">Last Modified</th><th className="font-normal">Status</th><th className="px-[14px] text-right font-normal">Action</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((rule, index) => (
                <tr key={rule.id} className={`h-[58px] border-b border-[#e4e4e4] last:border-b-0 ${rule.active ? "" : "text-[#9a9a9a]"}`}>
                  <td className="px-[14px]">
                    <div className="flex items-center gap-2">
                      <span className="w-5 font-medium">{index + 1}</span>
                      <button type="button" aria-label={`Move ${rule.name} up`} disabled={busy || index === 0} onClick={() => move(index, -1)} className="flex size-7 items-center justify-center rounded-lg border border-[#e4e4e4] text-black disabled:opacity-30">↑</button>
                      <button type="button" aria-label={`Move ${rule.name} down`} disabled={busy || index === rules.length - 1} onClick={() => move(index, 1)} className="flex size-7 items-center justify-center rounded-lg border border-[#e4e4e4] text-black disabled:opacity-30">↓</button>
                    </div>
                  </td>
                  <td className="font-medium">{rule.name}</td>
                  <td>{rule.destinationName}<span className="ml-2 rounded-lg border border-[#e4e4e4] bg-[#f9f9f9] px-2 py-[3px] text-xs capitalize leading-none text-[#555653]">{rule.destinationType}</span></td>
                  <td className="font-medium">{ruleValue(rule)}<span className="ml-2 font-normal text-[#7c7c7c]">{rule.method === "percentage" ? "of salary" : "fixed"}</span></td>
                  <td className="whitespace-nowrap">{formatDate(rule.updatedAt)}</td>
                  <td>
                    <button type="button" role="switch" aria-checked={rule.active} aria-label={`${rule.name} is ${rule.active ? "active" : "paused"}`} disabled={busy} onClick={() => void change(() => api(`/api/rules/${rule.id}`, "PATCH", { active: !rule.active }))} className="flex items-center gap-2">
                      <span className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${rule.active ? "bg-[#33a7f5]" : "bg-[#d5d7da]"}`}><i className={`size-4 rounded-full bg-white transition-transform ${rule.active ? "translate-x-4" : ""}`} /></span>
                      <span className={rule.active ? "text-[#11b01e]" : "text-[#7c7c7c]"}>{rule.active ? "Active" : "Paused"}</span>
                    </button>
                  </td>
                  <td className="px-[14px]">
                    <div className="flex items-center justify-end gap-3 text-sm">
                      <button type="button" disabled={!destinations} onClick={() => setDialog({ kind: "form", rule })} className="rounded-lg border border-[#e4e4e4] bg-white px-3 py-2 leading-none text-black">Edit</button>
                      <button type="button" onClick={() => setDialog({ kind: "remove", rule })} className="rounded-lg border border-[#e4e4e4] bg-white px-3 py-2 leading-none text-[#e5484d]">Remove</button>
                    </div>
                  </td>
                </tr>
              ))}
              {!rules.length && <tr><td colSpan={7} className="h-[139px] text-center text-[15px] text-[#555653]">{data ? "No split rules yet. Create one to split your next salary automatically." : "Loading..."}</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="px-2.5 py-1.5 text-sm text-[#7c7c7c]">Rules run in this order. Whatever no rule claims stays in your salary account.</p>
      </section>

      {dialog?.kind === "form" && destinations && <RuleForm rule={dialog.rule} preset={dialog.preset} destinations={destinations} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog?.kind === "remove" && <ConfirmRemove name={dialog.rule.name} url={`/api/rules/${dialog.rule.id}`} message="This rule will stop running on future salaries. Past transactions are kept." onClose={() => setDialog(null)} onRemoved={saved} />}
    </DestinationPage>
  );
}
