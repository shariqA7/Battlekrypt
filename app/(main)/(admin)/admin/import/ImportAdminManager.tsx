"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass } from "@/components/ui/Button";
import DuplicateProofBadge from "@/components/ui/DuplicateProofBadge";
import { Panel } from "@/components/ui/Panel";
import { LAUNCH_CURRENCIES, formatMoney } from "@/lib/money";
import { usdLabel } from "@/lib/import-cost";
import type { ProofMatch } from "@/lib/proof-match";

interface Offer { importEnabled: boolean; size: number; priceAmount: number | null; priceCurrency: string | null; forSale: boolean }
interface Pending {
  id: string; orgName: string; email: string | null; packs: number; scans: number; priceAmount: number; priceCurrency: string;
  paymentReference: string | null; duplicate: ProofMatch | null; createdAt: string;
}
interface Cost {
  days: number; read: number; failed: number; inFlight: number; fromPlan: number; fromPacks: number; costUsd: number; avgCostUsd: number;
  inputTokens: number; outputTokens: number; cacheReadTokens: number;
  topOrganizers: { organizerId: string; orgName: string; scans: number; costUsd: number }[];
}

const input = "bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-2 h-[36px]";
const label = "block font-sans text-[11px] tracking-[0.8px] uppercase text-bk-muted mb-1";

export default function ImportAdminManager({ offer, pending, cost }: { offer: Offer; pending: Pending[]; cost: Cost }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(offer.importEnabled);
  const [size, setSize] = useState(String(offer.size));
  const [price, setPrice] = useState(offer.priceAmount === null ? "" : String(offer.priceAmount));
  const [currency, setCurrency] = useState(offer.priceCurrency ?? "USD");
  const [items, setItems] = useState(pending);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function saveSettings() {
    setBusy("settings");
    setMessage(null);
    const amount = price.trim() === "" ? null : Number(price);
    const res = await fetch("/api/admin/import-settings", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ importEnabled: enabled, scanPackSize: Number(size), scanPackPriceAmount: amount, scanPackPriceCurrency: amount === null ? null : currency }),
    });
    const body = await res.json().catch(() => null);
    setMessage(res.ok ? { kind: "ok", text: "Saved." } : { kind: "error", text: body?.error?.message ?? "Couldn't save." });
    setBusy(null);
    if (res.ok) router.refresh();
  }

  async function act(id: string, action: "approve" | "reject") {
    let note: string | undefined;
    if (action === "reject") {
      const entered = window.prompt("Reason for rejecting (shown to the organizer, optional):");
      if (entered === null) return;
      note = entered;
    }
    setBusy(id);
    setMessage(null);
    const res = await fetch(`/api/admin/scan-packs/${id}/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note }) });
    if (res.ok) setItems((prev) => prev.filter((r) => r.id !== id));
    else setMessage({ kind: "error", text: (await res.json().catch(() => null))?.error?.message ?? "Something went wrong." });
    setBusy(null);
  }

  return (
    <div className="space-y-6">
      {message && <p className={`font-sans text-[12px] ${message.kind === "ok" ? "text-bk-teal" : "text-bk-live"}`} role="status">{message.text}</p>}

      <Panel>
        <p className="font-sans font-medium text-bk-heading text-sm mb-3">Switch and scan pack offer</p>
        <label className="flex items-center gap-2 font-sans text-[13px] text-bk-heading mb-3">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Screenshot import is on (off = nobody can read a screenshot, plan scans stay as they are)
        </label>
        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className={label} htmlFor="pack-size">Scans in a pack</label>
            <input id="pack-size" className={`${input} w-[120px]`} inputMode="numeric" value={size} onChange={(e) => setSize(e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="pack-price">Price of a pack (empty = not for sale)</label>
            <input id="pack-price" className={`${input} w-[160px]`} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="pack-currency">Currency</label>
            <select id="pack-currency" className={`${input} w-[100px]`} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {LAUNCH_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <button type="button" disabled={busy === "settings"} onClick={saveSettings} className={buttonClass("primary", "sm", "")}>{busy === "settings" ? "Saving..." : "Save"}</button>
        </div>
        <p className="font-sans text-[11px] text-bk-muted mt-2">The monthly scans of each plan are edited under Plans (&quot;Result screenshots read per month&quot;).</p>
      </Panel>

      <section>
        <p className="font-sans font-medium text-bk-heading text-sm mb-3">Scan pack payments ({items.length})</p>
        {items.length === 0 ? (
          <p className="font-sans text-bk-muted text-xs">Nothing waiting.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {items.map((r) => (
              <div key={r.id} className="bg-bk-surface border border-bk-border p-3">
                <p className="font-sans text-bk-heading text-[13px]">{r.orgName}{r.email && <span className="text-bk-muted"> · {r.email}</span>}</p>
                <p className="font-sans text-bk-muted text-xs mt-0.5">
                  {r.packs} pack{r.packs === 1 ? "" : "s"} · {r.scans.toLocaleString("en-US")} scans · {formatMoney(r.priceAmount, r.priceCurrency)}
                </p>
                <a href={`/api/proofs/scan_pack/${r.id}`} target="_blank" rel="noopener noreferrer" className="font-sans text-[12px] text-bk-gold-light underline">View payment proof ↗</a>{" "}
                {r.paymentReference && <span className="font-mono text-[11px] text-bk-heading mr-2">ID {r.paymentReference}</span>}
                <DuplicateProofBadge match={r.duplicate} scope="admin" />
                <div className="flex gap-2 mt-2">
                  <button type="button" disabled={busy === r.id} onClick={() => act(r.id, "approve")} className={buttonClass("primary", "sm", "")}>Approve</button>
                  <button type="button" disabled={busy === r.id} onClick={() => act(r.id, "reject")}
                    className="border border-bk-border text-bk-body font-sans text-[11px] uppercase px-3 min-h-[40px] sm:min-h-[32px] inline-flex items-center justify-center disabled:opacity-50">Reject</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <Panel>
        <p className="font-sans font-medium text-bk-heading text-sm mb-1">What the reads cost (last {cost.days} days)</p>
        <p className="font-sans text-[11px] text-bk-muted mb-3">From the tokens each call used and the prices in lib/result-import-model.ts. Check them against Anthropic&apos;s price list.</p>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-sans text-[13px]">
          <div><dt className={label}>Scans read</dt><dd className="font-mono text-bk-heading">{cost.read.toLocaleString("en-US")}</dd></div>
          <div><dt className={label}>Total cost</dt><dd className="font-mono text-bk-heading">{usdLabel(cost.costUsd)}</dd></div>
          <div><dt className={label}>Per scan</dt><dd className="font-mono text-bk-heading">{usdLabel(cost.avgCostUsd)}</dd></div>
          <div><dt className={label}>Given back (failed)</dt><dd className="font-mono text-bk-heading">{cost.failed.toLocaleString("en-US")}</dd></div>
          <div><dt className={label}>From plans</dt><dd className="font-mono text-bk-heading">{cost.fromPlan.toLocaleString("en-US")}</dd></div>
          <div><dt className={label}>From packs</dt><dd className="font-mono text-bk-heading">{cost.fromPacks.toLocaleString("en-US")}</dd></div>
          <div><dt className={label}>Tokens in / out</dt><dd className="font-mono text-bk-heading">{cost.inputTokens.toLocaleString("en-US")} / {cost.outputTokens.toLocaleString("en-US")}</dd></div>
          <div><dt className={label}>Cached input</dt><dd className="font-mono text-bk-heading">{cost.cacheReadTokens.toLocaleString("en-US")}</dd></div>
        </dl>
        {cost.topOrganizers.length > 0 && (
          <table className="w-full mt-4 font-sans text-[12px]">
            <thead><tr className="text-left text-bk-muted"><th className="py-1">Organizer</th><th className="py-1 text-right">Scans</th><th className="py-1 text-right">Cost</th></tr></thead>
            <tbody>
              {cost.topOrganizers.map((o) => (
                <tr key={o.organizerId} className="border-t border-bk-border text-bk-heading">
                  <td className="py-1">{o.orgName}</td><td className="py-1 text-right font-mono">{o.scans.toLocaleString("en-US")}</td><td className="py-1 text-right font-mono">{usdLabel(o.costUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
