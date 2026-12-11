"use client";

// Organizer: sell places in a later stage in advance, and approve or reject the purchases.
//   Direct entry  = a team that isn't in the tournament buys straight into the stage.
//   Comeback      = a team that was eliminated buys back in.
// Who bought a slot is shown here to the organizer only; nothing public shows how a team got into a stage.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toLocalInput } from "@/components/tournaments/VenuePicker";
import { buttonClass } from "@/components/ui/Button";
import { Panel, SectionHeading } from "@/components/ui/Panel";
import DuplicateProofBadge from "@/components/ui/DuplicateProofBadge";
import type { ProofMatch } from "@/lib/proof-match";
import { SUPPORTED_CURRENCIES, formatMoney } from "@/lib/money";
import { toast } from "@/lib/toast";

export interface SlotStage {
  id: string;
  name: string;
  order: number;
  status: string;
  startAt: string | null;
  slotCount: number | null;
  slotCurrency: string | null;
  directPriceAmount: number | null;
  comebackPriceAmount: number | null;
  slotSalesCloseAt: string | null;
}

interface Purchase {
  id: string;
  kind: "direct" | "comeback";
  status: "pending" | "approved" | "rejected";
  priceAmount: string | number;
  priceCurrency: string;
  paymentProofUrl: string | null;
  paymentReference: string | null;
  rejectReason: string | null;
  refundStatus: string;
  teamName: string | null;
  createdAt: string;
  stage: { id: string; name: string; order: number };
  player: { id: string; firstName: string | null; lastName: string | null };
  proofMatch: ProofMatch | null;
}

const input = "bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-2.5 h-[38px] w-full";
const lbl = "block font-sans text-[10px] uppercase tracking-[0.8px] text-bk-muted mb-1 mt-3";

async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (res.ok) return { ok: true as const, data: await res.json() };
  const j = await res.json().catch(() => ({}));
  return { ok: false as const, message: (j.error?.message as string) ?? "Something went wrong." };
}

function SlotForm({ stage, locked }: { stage: SlotStage; locked: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [f, setF] = useState({
    count: stage.slotCount?.toString() ?? "",
    currency: stage.slotCurrency ?? "USD",
    direct: stage.directPriceAmount?.toString() ?? "",
    comeback: stage.comebackPriceAmount?.toString() ?? "",
    close: toLocalInput(stage.slotSalesCloseAt),
  });
  const selling = !!stage.slotCount;
  const started = stage.status !== "upcoming";

  async function save(stop = false) {
    setBusy(true);
    setMsg(null);
    const body = stop
      ? { slotCount: null, slotCurrency: null, directPriceAmount: null, comebackPriceAmount: null, slotSalesCloseAt: null }
      : {
          slotCount: f.count.trim() === "" ? null : Number(f.count),
          slotCurrency: f.currency,
          directPriceAmount: f.direct.trim() === "" ? null : Number(f.direct),
          comebackPriceAmount: f.comeback.trim() === "" ? null : Number(f.comeback),
          slotSalesCloseAt: f.close ? new Date(f.close).toISOString() : null,
        };
    const r = await api(`/api/stages/${stage.id}/slots`, "PUT", body);
    setBusy(false);
    if (!r.ok) return setMsg(r.message);
    toast(stop ? "Stopped selling slots." : "Saved.");
    router.refresh();
  }

  return (
    <div className="border border-bk-border bg-bk-bg p-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-sans font-bold text-[15px] text-bk-heading">{stage.name}</p>
        <span className="font-sans text-[11px] uppercase tracking-[0.8px] text-bk-muted">{selling ? "Selling slots" : "Not selling"}</span>
      </div>
      {started ? (
        <p className="font-sans text-[12px] text-bk-muted mt-2">This stage has started, so its slots can no longer be changed.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={lbl}>Slots for sale</label>
              <input className={input} inputMode="numeric" value={f.count} onChange={(e) => setF({ ...f, count: e.target.value })} placeholder="e.g. 4" />
            </div>
            <div>
              <label className={lbl}>Currency</label>
              <select className={input} value={f.currency} disabled={locked} onChange={(e) => setF({ ...f, currency: e.target.value })}>
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={lbl}>Direct price (not in the tournament)</label>
              <input className={input} inputMode="decimal" disabled={locked} value={f.direct} onChange={(e) => setF({ ...f, direct: e.target.value })} placeholder="blank = off" />
            </div>
            <div>
              <label className={lbl}>Comeback price (eliminated team)</label>
              <input className={input} inputMode="decimal" disabled={locked} value={f.comeback} onChange={(e) => setF({ ...f, comeback: e.target.value })} placeholder="blank = off" />
            </div>
          </div>
          <label className={lbl}>Sales close (blank = when the stage starts)</label>
          <input type="datetime-local" className={input} value={f.close} onChange={(e) => setF({ ...f, close: e.target.value })} />
          {locked && (
            <p className="font-sans text-[12px] text-bk-muted mt-2">Someone has bought a slot, so prices and currency are locked. You can still add slots or move the cutoff.</p>
          )}
          {msg && <p role="alert" className="font-sans text-[12px] text-bk-danger mt-2">{msg}</p>}
          <div className="flex flex-wrap gap-2 mt-4">
            <button type="button" disabled={busy} onClick={() => save(false)} className={buttonClass("primary", "sm")}>
              Save
            </button>
            {selling && !locked && (
              <button type="button" disabled={busy} onClick={() => save(true)} className={buttonClass("outline", "sm")}>
                Stop selling
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function StageSlotsPanel({
  tournamentId,
  stages,
  canSell,
  teamGame,
}: {
  tournamentId: string;
  stages: SlotStage[];
  canSell: boolean;
  teamGame: boolean;
}) {
  const router = useRouter();
  const [purchases, setPurchases] = useState<Purchase[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Bumped after an approve/reject to fetch the list again.
  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(`/api/tournaments/${tournamentId}/stage-slots`)
      .then((res) => (res.ok ? res.json() : []))
      .then((rows) => {
        if (live) setPurchases(rows);
      })
      .catch(() => {
        if (live) setPurchases([]);
      });
    return () => {
      live = false;
    };
  }, [tournamentId, reloads]);

  const later = [...stages].sort((a, b) => a.order - b.order).slice(1);
  const soldBy = (id: string) => (purchases ?? []).some((p) => p.stage.id === id && p.status !== "rejected");

  async function decide(id: string, action: "approve" | "reject") {
    const reason = action === "reject" ? window.prompt("Why isn't it accepted? (the buyer will see this, optional)") : undefined;
    if (action === "reject" && reason === null) return;
    setBusyId(id);
    setError(null);
    const r = await api(`/api/stage-slot-purchases/${id}/${action}`, "POST", action === "reject" ? { reason } : undefined);
    setBusyId(null);
    if (!r.ok) return setError(r.message);
    toast(action === "approve" ? "Slot approved. The team is in the stage." : "Rejected. The refund is now in your Refunds list.");
    setReloads((n) => n + 1);
    router.refresh();
  }

  const who = (p: Purchase) => p.teamName ?? [p.player.firstName, p.player.lastName].filter(Boolean).join(" ") ?? "Player";

  if (later.length === 0) return null;
  return (
    <section className="mb-10" aria-labelledby="slots-h">
      <SectionHeading>
        <span id="slots-h">Sell stage slots</span>
      </SectionHeading>
      <p className="font-sans text-[13px] text-bk-body mt-3 mb-4 max-w-2xl">
        Sell places in a later stage in advance, for a higher price if you like. A team that isn&apos;t in the tournament can buy straight into the stage, and a team that was knocked out can buy back in.
        {teamGame ? " Clubs buy for one of their teams." : ""} Other players and teams are never told who bought a slot.
      </p>

      {!canSell ? (
        <Panel className="p-4">
          <p className="font-sans text-[13px] text-bk-body">S and National tier events can&apos;t sell stage slots.</p>
        </Panel>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {later.map((s) => (
            <SlotForm key={`${s.id}-${s.slotCount}-${s.directPriceAmount}-${s.comebackPriceAmount}`} stage={s} locked={soldBy(s.id)} />
          ))}
        </div>
      )}

      <h3 className="font-sans font-bold text-[15px] text-bk-heading mt-8 mb-3">Slot purchases</h3>
      {error && <p role="alert" className="font-sans text-[12px] text-bk-danger mb-2">{error}</p>}
      {purchases === null ? (
        <p className="font-sans text-[13px] text-bk-muted">Loading…</p>
      ) : purchases.length === 0 ? (
        <p className="font-sans text-[13px] text-bk-muted">No slots bought yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {purchases.map((p) => (
            <li key={p.id} className="border border-bk-border bg-bk-surface p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-sans font-bold text-[14px] text-bk-heading break-words">
                  {who(p)} <span className="font-normal text-bk-muted">· {p.stage.name}</span>
                </p>
                <span className="font-sans text-[11px] uppercase tracking-[0.8px] text-bk-muted">
                  {p.kind === "direct" ? "Direct entry" : "Comeback"} · {p.status}
                </span>
              </div>
              <p className="font-mono text-[13px] text-bk-gold-light mt-1">{formatMoney(Number(p.priceAmount), p.priceCurrency)}</p>
              {p.paymentReference && <p className="font-mono text-[12px] text-bk-body mt-1 break-all">Transaction ID: {p.paymentReference}</p>}
              {p.proofMatch && <div className="mt-2"><DuplicateProofBadge match={p.proofMatch} scope="organizer" /></div>}
              {p.status === "rejected" && (
                <p className="font-sans text-[12px] text-bk-muted mt-2">
                  {p.rejectReason ? `Reason: ${p.rejectReason}. ` : ""}
                  {p.refundStatus === "owed" ? "Refund owed to the buyer." : ""}
                </p>
              )}
              {p.status === "pending" && (
                <div className="flex flex-wrap gap-2 mt-3">
                  <button type="button" disabled={busyId === p.id} onClick={() => decide(p.id, "approve")} className={buttonClass("primary", "sm")}>
                    Approve
                  </button>
                  <button type="button" disabled={busyId === p.id} onClick={() => decide(p.id, "reject")} className={buttonClass("outline", "sm")}>
                    Reject
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
