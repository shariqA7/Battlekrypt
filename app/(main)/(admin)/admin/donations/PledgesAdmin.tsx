"use client";

// Admin: every active or paused monthly gift. Nothing here is charged automatically: donors are reminded, send the gift
// themselves, and you approve it under "Waiting for review" like any other donation.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/lib/money";

type Row = {
  id: string; donor: string; email: string; anonymous: boolean; amount: number; currency: string; campaign: string | null;
  status: "active" | "paused"; nextDueAt: string; overdue: boolean; remindersSent: number; giftsApproved: number;
  lastGiftAt: string | null; waitingApproval: boolean; since: string;
};

const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const FILTERS = [["all", "All"], ["due", "Due or late"], ["paused", "Paused"]] as const;

export default function PledgesAdmin({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shown = rows.filter((r) => (filter === "due" ? r.overdue : filter === "paused" ? r.status === "paused" : true));

  async function cancel(r: Row) {
    const note = prompt(`End ${r.donor}'s monthly gift? Add a reason (the donor will see it), or leave it blank.`);
    if (note === null) return;
    setBusy(r.id);
    setError(null);
    const res = await fetch(`/api/admin/donations/pledges/${r.id}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note }) });
    setBusy(null);
    if (res.ok) return router.refresh();
    setError((await res.json().catch(() => ({}))).error?.message ?? "Something went wrong.");
    router.refresh();
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Filter monthly gifts">
        {FILTERS.map(([key, label]) => (
          <button key={key} type="button" onClick={() => setFilter(key)} aria-pressed={filter === key}
            className={`font-sans text-[12px] px-3 py-1.5 border ${filter === key ? "border-bk-gold-light text-bk-heading" : "border-bk-border text-bk-body"}`}>
            {label}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="font-sans text-[12px] text-bk-live mb-2">{error}</p>}
      {shown.length === 0 ? (
        <p className="font-sans text-[12px] text-bk-muted">{rows.length === 0 ? "Nobody gives monthly yet." : "Nothing matches this filter."}</p>
      ) : (
        <ul className="divide-y divide-bk-border">
          {shown.map((r) => (
            <li key={r.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-sans text-[13px] text-bk-heading break-words">
                  {r.donor} <span className="text-bk-muted">{r.email}</span>{r.anonymous && <span className="text-bk-muted"> · anonymous on the public list</span>}
                </p>
                <p className="font-sans text-[12px] text-bk-body mt-0.5">
                  <span className="text-bk-heading">{formatMoney(r.amount, r.currency)}</span> / month · {r.campaign ?? "General fund"}
                </p>
                <p className="font-sans text-[11px] text-bk-muted mt-0.5">
                  {r.status === "paused" ? "Paused" : r.waitingApproval ? "Payment waiting for your review" : r.overdue ? `Due since ${date(r.nextDueAt)} · ${r.remindersSent} reminder${r.remindersSent === 1 ? "" : "s"} sent` : `Next gift ${date(r.nextDueAt)}`}
                  {" · "}{r.giftsApproved} gift{r.giftsApproved === 1 ? "" : "s"} approved{r.lastGiftAt ? `, last ${date(r.lastGiftAt)}` : ""} · since {date(r.since)}
                </p>
              </div>
              <button type="button" disabled={busy === r.id} onClick={() => cancel(r)} className="font-sans text-[12px] text-bk-live underline disabled:opacity-50">End monthly gift</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
