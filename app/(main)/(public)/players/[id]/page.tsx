import { getPublicPlayerProfile } from "@/lib/services/tournaments";
import { getPublicBasicStats } from "@/lib/services/player-stats";
import { notFound } from "next/navigation";
import { VerifiedBadge } from "@/components/ui/VerifiedBadge";
import InitialTile from "@/components/ui/InitialTile";
import Stat from "@/components/ui/Stat";

const MODE: Record<string, string> = { solo: "Solo", duo: "Duo", squad: "Squad" };

export default async function PlayerProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const player = await getPublicPlayerProfile(id);
  if (!player) notFound();
  const stats = await getPublicBasicStats(id);

  return (
    <main className="flex-1 px-4 sm:px-6 py-8 sm:py-10 max-w-3xl mx-auto w-full">
      <div className="flex items-center gap-4 mb-8">
        <InitialTile name={player.user.displayName} size={64} round src={player.user.avatarUrl} />
        <div className="min-w-0">
          <p className="font-sans font-bold text-[11px] uppercase tracking-[1.6px] text-bk-muted mb-1">Player</p>
          <h1 className="font-sans font-extrabold text-2xl sm:text-3xl text-bk-heading flex items-center gap-2 flex-wrap">
            <span className="break-words min-w-0">{player.user.displayName}</span>
            {player.verified && <VerifiedBadge size={20} />}
          </h1>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Stat gold value={player._count.registrations} label="Events joined" />
        <Stat value={stats.overall.tournaments} label="Tournaments finished" />
        <Stat value={stats.overall.wins} label="Wins" />
        <Stat value={stats.overall.podiums} label="Top 3 finishes" />
      </div>

      {stats.games.length > 0 && (
        <section className="mt-8" aria-labelledby="by-game">
          <p id="by-game" className="font-sans font-bold text-bk-heading text-base mb-3">By game</p>
          <ul className="flex flex-col gap-2">
            {stats.games.map((g) => (
              <li key={`${g.gameId}:${g.mode}`} className="bg-bk-surface border border-bk-border px-4 py-3 flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-sans text-[14px] text-bk-heading min-w-0 break-words">
                  {g.gameName} <span className="text-bk-muted">· {MODE[g.mode] ?? g.mode}</span>
                </span>
                <span className="font-mono text-[12px] text-bk-body whitespace-nowrap">
                  {g.rating != null && <>Rating {g.rating} · </>}
                  {g.wins} win{g.wins === 1 ? "" : "s"} · {g.podiums} top 3
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
