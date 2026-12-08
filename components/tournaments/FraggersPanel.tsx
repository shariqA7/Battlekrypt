"use client";

// Organizer: when the top-fraggers list goes public, and a preview of what it would show. The list comes from
// the kills of each player in each match, entered in the Results section (Players, under a team).
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { FRAGGERS_LABELS, FRAGGERS_VISIBILITY, type FraggersVisibility } from "@/lib/fraggers";
import type { FraggerList } from "@/lib/services/fraggers";

const labelClass = "block font-sans text-[11px] tracking-[0.8px] uppercase text-bk-muted mb-1";
const btn = "font-sans font-bold text-[12px] tracking-[0.8px] uppercase px-3 min-h-[44px] sm:min-h-[38px] border disabled:opacity-45 disabled:cursor-not-allowed";
const primary = `${btn} bg-bk-primary text-bk-on-primary border-transparent`;

export default function FraggersPanel({
  tournamentId,
  mode,
  lists,
  editable,
}: {
  tournamentId: string;
  mode: FraggersVisibility;
  lists: FraggerList[];
  editable: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState<FraggersVisibility>(mode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/organizer/tournaments/${tournamentId}/fraggers`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visibility: value }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error?.message ?? "Couldn't save that.");
        return;
      }
      toast("Saved.", "success", 3000);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="fraggers-h" className="mb-8">
      <p id="fraggers-h" className="font-sans font-bold text-bk-heading text-base mb-1">Top fraggers</p>
      <p className="font-sans text-[12px] text-bk-muted mb-3">
        The five players with the most kills. Enter each player&apos;s kills under a team in the Results section above; a
        player who didn&apos;t join a match is left blank. Choose when the list goes public.
      </p>

      <div className="border border-bk-border bg-bk-surface p-3 flex flex-wrap items-end gap-3">
        <div>
          <label className={labelClass} htmlFor="fraggers-mode">Show the list to everyone</label>
          <select
            id="fraggers-mode"
            className="bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-3 h-[38px]"
            value={value}
            disabled={!editable}
            onChange={(e) => setValue(e.target.value as FraggersVisibility)}
          >
            {FRAGGERS_VISIBILITY.map((v) => <option key={v} value={v}>{FRAGGERS_LABELS[v]}</option>)}
          </select>
        </div>
        {editable && <button type="button" className={primary} disabled={busy || value === mode} onClick={save}>Save</button>}
      </div>
      {error && <p role="alert" className="font-sans text-[12px] text-bk-live mt-2">{error}</p>}

      {lists.length === 0 ? (
        <p className="font-sans text-[12px] text-bk-muted mt-3">No player kills entered yet.</p>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {lists.map((l) => (
            <div key={l.groupId ?? "all"} className="border border-bk-border bg-bk-surface p-3">
              <p className="font-sans font-bold text-[13px] text-bk-heading">
                {l.label}{" "}
                <span className={`font-normal text-[11px] uppercase tracking-[0.8px] ${l.visible ? "text-bk-teal" : "text-bk-amber"}`}>
                  {l.visible ? "· public" : "· not public yet"}
                </span>
              </p>
              <ol className="mt-1">
                {l.fraggers.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-baseline justify-between gap-2 font-sans text-[13px]">
                    <span className="min-w-0 break-words text-bk-heading">{f.rank}. {f.name} <span className="text-bk-muted">({f.teamName})</span></span>
                    <span className="font-mono text-bk-gold-light shrink-0">{f.kills}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
