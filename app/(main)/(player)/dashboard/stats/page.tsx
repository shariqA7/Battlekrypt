// "My stats": private to the player. Everyone sees the basics. A paid player plan adds the deeper numbers,
// match history, rating over time and CSV export. Nothing here gates joining, rating or tier eligibility.
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyStats } from "@/lib/services/player-stats";
import Stat from "@/components/ui/Stat";
import { Panel, SectionHeading } from "@/components/ui/Panel";
import { ButtonLink } from "@/components/ui/Button";

export const metadata = { title: "My stats" };

const MODE: Record<string, string> = { solo: "Solo", duo: "Duo", squad: "Squad" };
const th = "text-left font-sans text-[10px] uppercase tracking-[0.8px] text-bk-muted font-normal py-2 pr-4 whitespace-nowrap";
const td = "font-mono text-[13px] text-bk-heading py-2 pr-4 whitespace-nowrap";
const dash = "—";
const n = (v: number | null | undefined) => (v == null ? dash : String(v));

function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const w = 160, h = 36, min = Math.min(...points), max = Math.max(...points), span = max - min || 1;
  const d = points.map((p, i) => `${i === 0 ? "M" : "L"}${((i / (points.length - 1)) * w).toFixed(1)},${(h - 3 - ((p - min) / span) * (h - 6)).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label="Rating over time" className="text-bk-teal">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export default async function MyStatsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirectTo=/dashboard/stats");
  const stats = await getMyStats(user.id);
  if (!stats) redirect("/dashboard");
  const more = stats.more;

  return (
    <main className="flex-1 px-4 sm:px-6 py-8 sm:py-10 max-w-3xl mx-auto w-full">
      <ButtonLink href="/dashboard" variant="ghost" size="sm" className="mb-3 -ml-3">← Dashboard</ButtonLink>
      <SectionHeading className="!text-[22px] sm:!text-[26px] mb-2">My stats</SectionHeading>
      <p className="font-sans text-bk-body text-sm mb-6 pl-[19px]">Only you can see this page. Results count once a tournament is completed.</p>

      <div className="grid grid-cols-3 gap-3 mb-8">
        <Stat gold value={stats.overall.tournaments} label="Tournaments" />
        <Stat value={stats.overall.wins} label="Wins" />
        <Stat value={stats.overall.podiums} label="Top 3 finishes" />
      </div>

      {stats.games.length === 0 ? (
        <p className="font-sans text-[13px] text-bk-muted">Your stats will appear here after you finish your first tournament.</p>
      ) : (
        <>
          <p className="font-sans font-bold text-bk-heading text-base mb-3">By game</p>
          <Panel className="p-4 mb-8 overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Game</th><th className={th}>Rating</th><th className={th}>Played</th><th className={th}>Wins</th><th className={th}>Top 3</th>
                  {more && <><th className={th}>Avg place</th><th className={th}>Matches</th><th className={th}>Kills</th><th className={th}>Kills / match</th></>}
                </tr>
              </thead>
              <tbody>
                {more
                  ? more.games.map((g) => (
                      <tr key={`${g.gameId}:${g.mode}`} className="border-t border-bk-border">
                        <td className="font-sans text-[13px] text-bk-heading py-2 pr-4">{g.gameName} <span className="text-bk-muted">· {MODE[g.mode] ?? g.mode}</span></td>
                        <td className={td}>{n(g.rating)}</td><td className={td}>{g.tournaments}</td><td className={td}>{g.wins}</td><td className={td}>{g.podiums}</td>
                        <td className={td}>{n(g.avgPlacement)}</td><td className={td}>{g.matches}</td><td className={td}>{g.kills}</td><td className={td}>{n(g.killsPerMatch)}</td>
                      </tr>
                    ))
                  : stats.games.map((g) => (
                      <tr key={`${g.gameId}:${g.mode}`} className="border-t border-bk-border">
                        <td className="font-sans text-[13px] text-bk-heading py-2 pr-4">{g.gameName} <span className="text-bk-muted">· {MODE[g.mode] ?? g.mode}</span></td>
                        <td className={td}>{n(g.rating)}</td><td className={td}>{g.tournaments}</td><td className={td}>{g.wins}</td><td className={td}>{g.podiums}</td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </Panel>
        </>
      )}

      {!more ? (
        <Panel className="p-5">
          <p className="font-sans font-bold text-bk-heading text-base mb-1">Want the full picture?</p>
          <p className="font-sans text-[13px] text-bk-body mb-4">
            A paid player plan adds average placement, kills per match, results by competitive tier, your match history, rating over time and CSV export. Joining, playing and your rating always stay free.
          </p>
          <ButtonLink href="/plans" variant="primary" size="sm">See player plans</ButtonLink>
        </Panel>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <p className="font-sans font-bold text-bk-heading text-base">Export</p>
            <div className="flex flex-wrap gap-2">
              <ButtonLink href="/api/players/me/stats/export?type=summary" variant="outline" size="sm">Summary CSV</ButtonLink>
              <ButtonLink href="/api/players/me/stats/export?type=tournaments" variant="outline" size="sm">Tournaments CSV</ButtonLink>
              <ButtonLink href="/api/players/me/stats/export?type=matches" variant="outline" size="sm">Matches CSV</ButtonLink>
            </div>
          </div>

          {more.tiers.length > 0 && (
            <>
              <p className="font-sans font-bold text-bk-heading text-base mt-8 mb-3">By competitive tier</p>
              <Panel className="p-4 mb-8 overflow-x-auto">
                <table className="w-full">
                  <thead><tr><th className={th}>Tier</th><th className={th}>Played</th><th className={th}>Wins</th><th className={th}>Top 3</th><th className={th}>Avg place</th></tr></thead>
                  <tbody>
                    {more.tiers.map((t) => (
                      <tr key={t.tier} className="border-t border-bk-border">
                        <td className="font-sans text-[13px] text-bk-heading py-2 pr-4">{t.tier === "none" ? "Not tiered" : `${t.tier} tier`}</td>
                        <td className={td}>{t.tournaments}</td><td className={td}>{t.wins}</td><td className={td}>{t.podiums}</td><td className={td}>{n(t.avgPlacement)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
            </>
          )}

          {more.ratingHistory.length > 0 && (
            <>
              <p className="font-sans font-bold text-bk-heading text-base mb-1">Rating over time</p>
              <p className="font-sans text-[12px] text-bk-muted mb-3">Recorded from the day this feature started.</p>
              <div className="flex flex-col gap-4 mb-8">
                {Object.entries(
                  more.ratingHistory.reduce<Record<string, typeof more.ratingHistory>>((acc, c) => {
                    const k = `${c.gameName} · ${MODE[c.mode] ?? c.mode}`;
                    (acc[k] ??= []).push(c);
                    return acc;
                  }, {})
                ).map(([label, list]) => (
                  <Panel key={label} className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="font-sans font-bold text-[14px] text-bk-heading">{label}</p>
                      <Sparkline points={[list[0].before, ...list.map((c) => c.after)]} />
                    </div>
                    <ul className="mt-2">
                      {[...list].reverse().slice(0, 5).map((c, i) => (
                        <li key={i} className="flex justify-between gap-3 font-sans text-[12px] text-bk-body py-1 border-t border-bk-border first:border-0">
                          <span className="min-w-0 break-words">{c.tournamentName}</span>
                          <span className="font-mono whitespace-nowrap">{c.before} → {c.after} <span className={c.after >= c.before ? "text-bk-teal" : "text-bk-live"}>({c.after >= c.before ? "+" : ""}{c.after - c.before})</span></span>
                        </li>
                      ))}
                    </ul>
                  </Panel>
                ))}
              </div>
            </>
          )}

          {more.recentMatches.length > 0 && (
            <>
              <p className="font-sans font-bold text-bk-heading text-base mb-3">Recent matches</p>
              <Panel className="p-4 overflow-x-auto">
                <table className="w-full">
                  <thead><tr><th className={th}>Tournament</th><th className={th}>Match</th><th className={th}>Place</th><th className={th}>Team kills</th><th className={th}>Your kills</th></tr></thead>
                  <tbody>
                    {more.recentMatches.slice(0, 30).map((m, i) => (
                      <tr key={i} className="border-t border-bk-border">
                        <td className="font-sans text-[13px] text-bk-heading py-2 pr-4">{m.tournamentName}</td>
                        <td className={td}>{m.matchName ?? (m.matchNo != null ? `#${m.matchNo}` : dash)}</td>
                        <td className={td}>{m.placement}</td>
                        <td className={td}>{m.teamKills}</td>
                        <td className={td}>{m.played ? n(m.playerKills) : "absent"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="font-sans text-[11px] text-bk-muted mt-3">Showing the latest 30. The Matches CSV has them all. A dash means the organizer only entered team totals.</p>
              </Panel>
            </>
          )}
        </>
      )}
    </main>
  );
}
