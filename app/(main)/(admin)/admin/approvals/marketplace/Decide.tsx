"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ghost, input, primary } from "@/components/marketplace/ui";

export default function Decide({ id, dispute }: { id: string; dispute: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(action: string, text: string) {
    if (!confirm(`${text}? This can’t be undone.`)) return;
    setBusy(true); setError("");
    const r = await fetch(`/api/admin/marketplace/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, note }) });
    if (!r.ok) setError((await r.json().catch(() => null))?.error?.message ?? "That didn’t work.");
    router.refresh();
    setBusy(false);
  }
  const choices = dispute
    ? [["dispute_for_seller", "Decide for seller"], ["dispute_for_buyer", "Decide for buyer"]]
    : [["approve", "Approve"], ["reject", "Reject"]];
  return (
    <div>
      <input aria-label="Note" placeholder="Note (optional)" className={input} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex gap-2 mt-2">
        {choices.map(([a, t], i) => <button key={a} className={i === 0 ? primary : ghost} disabled={busy} onClick={() => send(a, t)}>{t}</button>)}
      </div>
      {error && <p role="alert" className="text-bk-live text-[12px] mt-1">{error}</p>}
    </div>
  );
}
