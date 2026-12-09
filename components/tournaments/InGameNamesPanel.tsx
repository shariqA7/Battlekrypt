"use client";

// Organizer: the handle each player uses in the game. Results are entered, and later read from screenshots, by
// these names. Two players can't share one. Leave a name empty to fall back to the platform name.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { IGN_MAX } from "@/lib/fraggers";
import type { AdminTeam } from "@/lib/services/match-results";

const inputClass = "bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-2 h-[36px] w-full min-w-0";
const btn = "font-sans font-bold text-[12px] tracking-[0.8px] uppercase px-3 min-h-[44px] sm:min-h-[38px] border disabled:opacity-45 disabled:cursor-not-allowed";
const primary = `${btn} bg-bk-primary text-bk-on-primary border-transparent`;

export default function InGameNamesPanel({ tournamentId, teams, editable }: { tournamentId: string; teams: AdminTeam[]; editable: boolean }) {
  const router = useRouter();
  const initial: Record<string, string> = {};
  for (const t of teams) for (const p of t.players) initial[`${t.registrationId}:${p.playerId}`] = p.inGameName ?? "";
  const [names, setNames] = useState<Record<string, string>>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const withPlayers = teams.filter((t) => t.players.length > 0);
  if (withPlayers.length === 0) return null;

  const changed = Object.keys(names).filter((k) => names[k] !== initial[k]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const entries = changed.map((k) => {
        const [registrationId, playerId] = k.split(":");
        return { registrationId, playerId, inGameName: names[k] };
      });
      const res = await fetch(`/api/organizer/tournaments/${tournamentId}/in-game-names`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error?.message ?? "Couldn't save the names.");
        return;
      }
      toast(`Saved ${json.saved} name${json.saved === 1 ? "" : "s"}.`, "success", 3000);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mb-8 border border-bk-border bg-bk-surface">
      <summary className="cursor-pointer px-3 py-2 font-sans font-bold text-[14px] text-bk-heading">In-game names</summary>
      <div className="p-3">
        <p className="font-sans text-[12px] text-bk-muted mb-3">
          The name each player uses in the game. Results are entered by these names (and, later, read from screenshots by them),
          so each one must be different.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {withPlayers.map((t) => (
            <div key={t.registrationId} className="border border-bk-border p-2">
              <p className="font-sans font-bold text-[13px] text-bk-heading mb-1 break-words">{t.name}</p>
              <ul className="flex flex-col gap-1.5">
                {t.players.map((p) => {
                  const key = `${t.registrationId}:${p.playerId}`;
                  return (
                    <li key={p.playerId}>
                      <input
                        aria-label={`In-game name of ${p.name} (${t.name})`}
                        className={inputClass}
                        maxLength={IGN_MAX}
                        placeholder={p.name}
                        disabled={!editable}
                        value={names[key] ?? ""}
                        onChange={(e) => setNames({ ...names, [key]: e.target.value })}
                      />
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        {error && <p role="alert" className="font-sans text-[12px] text-bk-live mt-2">{error}</p>}
        {editable && (
          <button type="button" className={`${primary} mt-3`} disabled={busy || changed.length === 0} onClick={save}>
            Save names{changed.length > 0 ? ` (${changed.length})` : ""}
          </button>
        )}
      </div>
    </details>
  );
}
