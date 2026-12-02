"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Pause, resume or end a series as an admin. The organizer is told, with the note if you write one.
export default function SeriesAdminActions({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (status === "ended") return null;

  async function act(action: "pause" | "resume" | "end") {
    const note = window.prompt(action === "resume" ? "Note for the organizer (optional)" : `Why are you ${action === "pause" ? "pausing" : "ending"} it? The organizer will see this.`);
    if (note === null) return;
    if (action === "end" && !confirm("End this series for good? Upcoming sessions nobody joined are cancelled.")) return;
    setBusy(true); setError(null);
    const res = await fetch(`/api/admin/scrim-series/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, note }) });
    setBusy(false);
    if (!res.ok) return setError((await res.json().catch(() => ({}))).error?.message ?? "Something went wrong.");
    router.refresh();
  }

  const btn = "border border-bk-border text-bk-heading font-sans text-[11px] uppercase tracking-[0.8px] px-3 h-[30px] disabled:opacity-50";
  return (
    <>
      {status === "active" && <button disabled={busy} className={btn} onClick={() => act("pause")}>Pause</button>}
      {status === "paused" && <button disabled={busy} className={btn} onClick={() => act("resume")}>Resume</button>}
      <button disabled={busy} className={`${btn} text-bk-live`} onClick={() => act("end")}>End</button>
      {error && <span className="font-sans text-[12px] text-bk-live" role="alert">{error}</span>}
    </>
  );
}
