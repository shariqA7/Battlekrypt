"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// The payer says whether a refund the organizer marked as sent really arrived.
export default function RefundReceipt({ registrationId, slotPurchaseId }: { registrationId?: string; slotPurchaseId?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function answer(received: boolean) {
    if (!received && !confirm("Tell the organizer and our team that the money has not arrived?")) return;
    setBusy(true); setMsg(null);
    const res = await fetch("/api/refunds/receipt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(slotPurchaseId ? { slotPurchaseId, received } : { registrationId, received }) });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg(body.error?.message ?? "Something went wrong.");
    if (!received) setMsg(body.disputeOpened ? "Thanks. We told the organizer and opened a dispute for our team to review." : "Thanks. We told the organizer.");
    router.refresh();
  }

  return (
    <div className="mt-2">
      <p className="font-sans text-[12px] text-bk-body mb-1.5">The organizer says this refund was sent. Did you receive it?</p>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy} onClick={() => answer(true)} className="bg-white text-bk-bg font-sans font-bold text-[11px] uppercase tracking-[0.8px] px-4 h-[32px] disabled:opacity-50">Yes, I received it</button>
        <button disabled={busy} onClick={() => answer(false)} className="border border-bk-border text-bk-live font-sans text-[11px] uppercase tracking-[0.8px] px-4 h-[32px] disabled:opacity-50">No, it hasn&apos;t arrived</button>
      </div>
      {msg && <p className="font-sans text-[12px] text-bk-body mt-1.5" role="status">{msg}</p>}
    </div>
  );
}
