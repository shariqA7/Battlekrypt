"use client";

// The results table: one row per team with its rank, logo and name, total points, then for every match
// the placement (P), kills (K) and points for that match (Pts). One table per group, plus "All groups"
// when there are several. Top-3 placements are coloured like a tournament broadcast; on a phone the
// rank and team stay in view while the matches scroll sideways.
import { useState } from "react";
import TeamBadge from "@/components/tournaments/TeamBadge";
import { ordinal } from "@/lib/scoring";
import type { ResultsScope, ResultsView } from "@/lib/services/match-results";

const medal = (place: number | undefined) =>
  place === 1 ? "bg-bk-gold-from/35 text-bk-heading" : place === 2 ? "bg-bk-muted/25 text-bk-heading" : place === 3 ? "bg-orange-700/30 text-bk-heading" : "";

function Trophy({ place }: { place: number }) {
  const color = place === 1 ? "text-bk-gold-light" : place === 2 ? "text-bk-muted" : "text-orange-500";
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={color}>
      <path d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.9V17h3v2H8v-2h3v-2.1A5 5 0 0 1 8.3 12H8a4 4 0 0 1-4-4V5h3V3Zm-1 4v1a2 2 0 0 0 2 2V7H6Zm12 0h-2v3a2 2 0 0 0 2-2V7Z" />
    </svg>
  );
}

export default function ResultsTable({ view }: { view: ResultsView }) {
  const tabs: { key: string; scope: ResultsScope }[] = [
    ...(view.overall ? [{ key: "overall", scope: view.overall }] : []),
    ...view.scopes.map((s) => ({ key: s.roomId ?? "single", scope: s })),
  ];
  const [active, setActive] = useState(tabs[0]?.key ?? "");
  if (tabs.length === 0) return null;
  const current = tabs.find((t) => t.key === active) ?? tabs[0];
  const scope = current.scope;
  const isOverall = current.key === "overall";

  return (
    <div>
      {tabs.length > 1 && (
        <div role="tablist" aria-label="Results by group" className="flex flex-wrap gap-2 mb-3">
          {tabs.map((t) => (
            <button
              key={t.key} type="button" role="tab" aria-selected={t.key === current.key} onClick={() => setActive(t.key)}
              className={`px-3 min-h-[40px] font-sans font-bold text-[12px] tracking-[0.8px] uppercase border transition-colors ${t.key === current.key ? "border-bk-gold-light bg-bk-gold-from/10 text-bk-heading" : "border-bk-border text-bk-muted hover:border-bk-gold-light/60"}`}
            >
              {t.scope.label}
            </button>
          ))}
        </div>
      )}

      <div className="overflow-x-auto border border-bk-border bg-bk-bg">
        <table className="w-full border-collapse font-sans text-[13px] whitespace-nowrap">
          <thead>
            <tr className="bg-bk-surface text-bk-muted">
              <th scope="col" rowSpan={2} className="sticky left-0 z-20 bg-bk-surface px-3 py-2 text-left w-[64px] font-bold uppercase tracking-[0.8px] text-[11px]">Rank</th>
              <th scope="col" rowSpan={2} className="sticky left-[64px] z-20 bg-bk-surface px-3 py-2 text-left min-w-[170px] font-bold uppercase tracking-[0.8px] text-[11px] border-r border-bk-border">Team</th>
              <th scope="col" rowSpan={2} className="px-3 py-2 text-right font-bold uppercase tracking-[0.8px] text-[11px]">Total</th>
              {isOverall ? (
                <>
                  <th scope="col" rowSpan={2} className="px-3 py-2 text-right font-bold uppercase tracking-[0.8px] text-[11px]">Placement pts</th>
                  <th scope="col" rowSpan={2} className="px-3 py-2 text-right font-bold uppercase tracking-[0.8px] text-[11px]">Kills</th>
                  <th scope="col" rowSpan={2} className="px-3 py-2 text-right font-bold uppercase tracking-[0.8px] text-[11px]">Wins</th>
                  <th scope="col" rowSpan={2} className="px-3 py-2 text-right font-bold uppercase tracking-[0.8px] text-[11px]">Matches</th>
                </>
              ) : (
                scope.matches.map((m) => (
                  <th key={m.number} scope="colgroup" colSpan={3} className="px-3 py-2 text-center border-l border-bk-border font-bold text-bk-heading">
                    Match {m.number}
                    {m.mapName && <span className="block text-[11px] font-normal text-bk-muted">{m.mapName}</span>}
                  </th>
                ))
              )}
            </tr>
            {!isOverall && (
              <tr className="bg-bk-surface text-bk-muted text-[11px]">
                {scope.matches.map((m) => (
                  <ColumnPair key={m.number} />
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {scope.rows.map((r) => (
              <tr key={r.registrationId} className="border-t border-bk-border">
                <th scope="row" className="sticky left-0 z-10 bg-bk-bg px-3 py-2 text-left font-normal">
                  <span className="inline-flex items-center gap-1.5">
                    {r.rank <= 3 && r.totalPoints > 0 ? <Trophy place={r.rank} /> : null}
                    <span className={r.rank <= 3 ? "text-bk-heading font-bold" : "text-bk-muted"}>{ordinal(r.rank)}</span>
                  </span>
                </th>
                <td className="sticky left-[64px] z-10 bg-bk-bg px-3 py-2 border-r border-bk-border max-w-[260px]">
                  <TeamBadge name={r.name} logoUrl={r.logoUrl} kind={r.kind} />
                </td>
                <td className="px-3 py-2 text-right font-mono font-bold text-bk-heading">{r.totalPoints}</td>
                {isOverall ? (
                  <>
                    <td className="px-3 py-2 text-right font-mono text-bk-body">{r.placementPoints}</td>
                    <td className="px-3 py-2 text-right font-mono text-bk-body">{r.kills}</td>
                    <td className="px-3 py-2 text-right font-mono text-bk-body">{r.wins}</td>
                    <td className="px-3 py-2 text-right font-mono text-bk-body">{r.played}</td>
                  </>
                ) : (
                  scope.matches.map((m) => {
                    const c = r.matches[m.number];
                    return (
                      <MatchCells key={m.number} placement={c?.placement} kills={c?.kills} points={c?.total} />
                    );
                  })
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!isOverall && scope.matches.length > 0 && (
        <p className="font-sans text-[11px] text-bk-muted mt-2">P = placement in the match, K = kills, Pts = points for that match (placement points + kill points). Total is the sum of every match.</p>
      )}
      {isOverall && <p className="font-sans text-[11px] text-bk-muted mt-2">Every team that has played, ranked together across all groups. Level teams are split by the tournament&apos;s tie-break order.</p>}
    </div>
  );
}

function ColumnPair() {
  return (
    <>
      <th scope="col" className="px-2 py-1 text-center border-l border-bk-border font-bold">P</th>
      <th scope="col" className="px-2 py-1 text-center font-bold">K</th>
      <th scope="col" className="px-2 py-1 text-center font-bold">Pts</th>
    </>
  );
}

function MatchCells({ placement, kills, points }: { placement?: number; kills?: number; points?: number }) {
  if (placement === undefined) {
    return (
      <>
        <td className="px-2 py-2 text-center text-bk-muted border-l border-bk-border">–</td>
        <td className="px-2 py-2 text-center text-bk-muted">–</td>
        <td className="px-2 py-2 text-center text-bk-muted">–</td>
      </>
    );
  }
  return (
    <>
      <td className={`px-2 py-2 text-center border-l border-bk-border ${medal(placement)}`}>{ordinal(placement)}</td>
      <td className="px-2 py-2 text-center font-mono text-bk-body">{kills}</td>
      <td className="px-2 py-2 text-center font-mono text-bk-heading">{points}</td>
    </>
  );
}
