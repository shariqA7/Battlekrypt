"use client";

// Postpone a tournament or session. Everything moves later by the same amount, the people who signed
// up are told why, and any room ID and password already entered is cleared (it was for the old time).
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";

const labelClass = "block font-sans text-[11px] tracking-[0.8px] uppercase text-bk-muted mb-1";
const inputClass = "bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-3 h-[38px] w-full";
const btn = "font-sans font-bold text-[12px] tracking-[0.8px] uppercase px-3 min-h-[44px] sm:min-h-[38px] border disabled:opacity-45 disabled:cursor-not-allowed";
const primary = `${btn} bg-bk-primary text-bk-on-primary border-transparent`;
const ghost = `${btn} border-bk-border text-bk-heading hover:border-bk-gold-light`;

export default function PostponePanel({
  tournamentId,
  startAt,
  inSeries,
}: {
  tournamentId: string;
  startAt: string | null;
  inSeries: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState("");
  const [reason, setReason] = useState("");
  const [shiftFollowing, setShiftFollowing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!startAt) return null;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/organizer/tournaments/${tournamentId}/postpone`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newStartAt: new Date(when).toISOString(), reason, shiftFollowing }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error?.message ?? "Couldn't postpone.");
        return;
      }
      toast(
        `Postponed${json.moved > 1 ? ` (${json.moved} sessions)` : ""}. Players were told.` +
          (json.clearedDetails > 0 ? ` ${json.clearedDetails} room${json.clearedDetails === 1 ? "" : "s"} need new details.` : ""),
        "success",
        6000
      );
      setOpen(false);
      setWhen("");
      setReason("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="postpone-h" className="mb-8">
      <p id="postpone-h" className="font-sans font-bold text-bk-heading text-base mb-1">Delayed or can&apos;t run today?</p>
      {!open ? (
        <>
          <p className="font-sans text-[12px] text-bk-muted mb-3">
            Move it to a later time. Everyone who signed up is told, and their entry stays valid.
          </p>
          <button type="button" className={ghost} onClick={() => setOpen(true)}>Postpone…</button>
        </>
      ) : (
        <div className="border border-bk-border bg-bk-surface p-4 grid gap-3 sm:grid-cols-2">
          <p className="sm:col-span-2 font-sans text-[12px] text-bk-muted">
            Currently starts {new Date(startAt).toLocaleString()}. The stages, groups, check-in and rooms move by the same amount.
            Room IDs and passwords you already entered are cleared, so add new ones for the new time.
          </p>
          <div>
            <label className={labelClass} htmlFor="postpone-when">New start</label>
            <input id="postpone-when" className={inputClass} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </div>
          <div>
            <label className={labelClass} htmlFor="postpone-reason">Reason (players see this)</label>
            <input id="postpone-reason" className={inputClass} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {inSeries && (
            <label className="sm:col-span-2 flex items-start gap-2 font-sans text-[13px] text-bk-heading">
              <input type="checkbox" className="mt-1" checked={shiftFollowing} onChange={(e) => setShiftFollowing(e.target.checked)} />
              <span>Also move the later sessions of this series by the same amount</span>
            </label>
          )}
          {error && <p role="alert" className="sm:col-span-2 font-sans text-[12px] text-bk-live">{error}</p>}
          <div className="sm:col-span-2 flex gap-2">
            <button type="button" className={primary} disabled={busy || !when || reason.trim().length < 3} onClick={submit}>Postpone</button>
            <button type="button" className={ghost} onClick={() => setOpen(false)}>Back</button>
          </div>
        </div>
      )}
    </section>
  );
}
