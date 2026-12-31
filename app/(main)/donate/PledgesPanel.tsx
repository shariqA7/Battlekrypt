"use client";

// The donor's monthly gifts: see what's due, pay this month, change the amount, pause or stop.
// Nothing is charged automatically: paying means sending the money yourself and uploading the screenshot, as for any donation.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { buttonClass } from "@/components/ui/Button";
import { formatMoney } from "@/lib/money";

interface Pledge {
  id: string;
  amount: number;
  currency: string;
  campaignTitle: string | null;
  status: "active" | "paused";
  nextDueAt: string;
  due: boolean;
  waitingApproval: boolean;
}

const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default function PledgesPanel({ pledges, payingId }: { pledges: Pledge[]; payingId: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(id: string, action: string, amount?: number) {
    setBusy(id);
    setError(null);
    const res = await fetch(`/api/donations/pledges/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, amount }) });
    setBusy(null);
    if (!res.ok) return setError((await res.json().catch(() => ({}))).error?.message ?? "Something went wrong.");
    router.refresh();
  }

  function change(p: Pledge) {
    const v = window.prompt(`New monthly amount in ${p.currency}`, String(p.amount));
    if (v === null) return;
    void act(p.id, "amount", Number(v));
  }

  return (
    <section className="mb-8" aria-label="Your monthly gifts">
      <h2 className="font-sans font-bold text-[15px] text-bk-heading mb-2">Your monthly gifts</h2>
      {error && <p role="alert" className="font-sans text-[12px] text-bk-live mb-2">{error}</p>}
      <ul className="flex flex-col gap-3">
        {pledges.map((p) => (
          <li key={p.id} className={`border bg-bk-surface px-4 py-3 ${payingId === p.id ? "border-bk-gold-light" : "border-bk-border"}`}>
            <p className="font-sans text-[14px] text-bk-heading">
              {formatMoney(p.amount, p.currency)} <span className="text-bk-muted">every month · {p.campaignTitle ?? "General fund"}</span>
            </p>
            <p className="font-sans text-[12px] text-bk-muted mt-0.5">
              {p.status === "paused" ? "Paused" : p.waitingApproval ? "This month's gift is waiting for approval" : p.due ? "This month's gift is due" : `Next gift ${date(p.nextDueAt)}`}
            </p>
            <div className="flex flex-wrap gap-2 mt-3">
              {!p.waitingApproval && (p.due || p.status === "paused") && (
                <Link href={`/donate?pledge=${p.id}`} className={buttonClass("primary", "sm")}>Pay this month&apos;s gift</Link>
              )}
              <button type="button" disabled={busy === p.id} onClick={() => change(p)} className={buttonClass("outline", "sm")}>Change amount</button>
              {p.status === "active" ? (
                <button type="button" disabled={busy === p.id} onClick={() => act(p.id, "pause")} className={buttonClass("ghost", "sm")}>Pause</button>
              ) : (
                <button type="button" disabled={busy === p.id} onClick={() => act(p.id, "resume")} className={buttonClass("ghost", "sm")}>Resume</button>
              )}
              <button type="button" disabled={busy === p.id} onClick={() => window.confirm("Stop this monthly gift? Gifts you've already made are not affected.") && act(p.id, "cancel")} className={buttonClass("ghost", "sm")}>Stop</button>
            </div>
          </li>
        ))}
      </ul>
      <p className="font-sans text-[11px] text-bk-muted mt-2">Nothing is taken from your account automatically. We remind you each month, you send the gift, and an admin approves it.</p>
    </section>
  );
}
