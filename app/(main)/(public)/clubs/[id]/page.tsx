// Public club page. Everyone sees the roster (in-game names only), teams, rankings per game, record and
// trophies. A paid club plan adds a banner, an About text, social links, an accent color and pinned trophies.
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPublicClub } from "@/lib/services/club-public";
import InitialTile from "@/components/ui/InitialTile";
import BannerImage from "@/components/ui/BannerImage";
import Stat from "@/components/ui/Stat";
import { Panel, SectionHeading } from "@/components/ui/Panel";
import { Badge, TierBadge } from "@/components/ui/Badge";

const SOCIAL_LABEL: Record<string, string> = { website: "Website", youtube: "YouTube", twitch: "Twitch", discord: "Discord", instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok" };

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const club = await getPublicClub(id);
  return { title: club ? `${club.name} · Club` : "Club" };
}

export default async function ClubPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const club = await getPublicClub(id);
  if (!club) notFound();

  const byGame = new Map<string, typeof club.roster>();
  for (const r of club.roster) byGame.set(r.gameName, [...(byGame.get(r.gameName) ?? []), r]);

  return (
    <main className="flex-1 px-4 sm:px-6 py-8 sm:py-10 max-w-3xl mx-auto w-full">
      {club.banner && <BannerImage src={club.banner} alt="" className="w-full h-32 sm:h-44 mb-6" />}

      <div className="flex items-center gap-4 mb-6" style={club.accent ? { borderLeft: `4px solid ${club.accent}`, paddingLeft: 12 } : undefined}>
        <InitialTile kind="club" name={club.name} size={64} src={club.logoUrl} />
        <div className="min-w-0">
          <p className="font-sans font-bold text-[11px] uppercase tracking-[1.6px] text-bk-muted mb-1">Club</p>
          <h1 className="font-sans font-extrabold text-2xl sm:text-3xl text-bk-heading break-words">{club.name}</h1>
        </div>
      </div>

      {club.bio && <p className="font-sans text-[14px] text-bk-body whitespace-pre-wrap mb-5 max-w-2xl">{club.bio}</p>}

      {club.links.length > 0 && (
        <ul className="flex flex-wrap gap-2 mb-6">
          {club.links.map((l) => (
            <li key={l.platform}>
              <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-block font-sans text-[12px] text-bk-heading border border-bk-border bg-bk-surface px-3 py-1.5 hover:bg-bk-surface-hover">
                {SOCIAL_LABEL[l.platform]}
              </a>
            </li>
          ))}
        </ul>
      )}

      <div className="grid grid-cols-3 gap-3 mb-8">
        <Stat gold value={club.record.tournaments} label="Tournaments" />
        <Stat value={club.record.wins} label="Wins" />
        <Stat value={club.record.podiums} label="Top 3 finishes" />
      </div>

      {club.games.length > 0 && (
        <section className="mb-8" aria-labelledby="teams-h">
          <p id="teams-h" className="font-sans font-bold text-bk-heading text-base mb-3">Teams and ranking</p>
          <div className="flex flex-col gap-3">
            {club.games.map((g) => (
              <Panel key={g.gameId} className="p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-sans font-bold text-[14px] text-bk-heading">{g.gameName}</p>
                  <span className="font-mono text-[12px] text-bk-body">Club rating {g.totalRating}</span>
                </div>
                <ul className="mt-2">
                  {g.teams.map((t) => (
                    <li key={t.name} className="flex flex-wrap justify-between gap-2 font-sans text-[13px] text-bk-body py-1 border-t border-bk-border first:border-0">
                      <span className="min-w-0 break-words">{t.name}{t.coachName ? <span className="text-bk-muted"> · coach {t.coachName}</span> : null}</span>
                      <span className="font-mono">{t.rating}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
            ))}
          </div>
        </section>
      )}

      {club.trophies.length > 0 && (
        <section className="mb-8" aria-labelledby="trophies-h">
          <p id="trophies-h" className="font-sans font-bold text-bk-heading text-base mb-3">Trophies</p>
          <ul className="flex flex-col gap-2">
            {club.trophies.map((t) => (
              <li key={t.tournamentId} className="bg-bk-surface border border-bk-border px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <a href={`/tournaments/${t.tournamentId}`} className="font-sans text-[14px] text-bk-heading min-w-0 break-words hover:underline">{t.name}</a>
                <span className="flex items-center gap-2 font-sans text-[12px] text-bk-muted">
                  {t.pinned && <Badge tone="neutral">Pinned</Badge>}
                  <TierBadge tier={t.tier} suffix="" />
                  {t.gameName}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="roster-h">
        <SectionHeading className="!text-[18px] mb-3"><span id="roster-h">Roster</span></SectionHeading>
        {club.roster.length === 0 ? (
          <p className="font-sans text-[13px] text-bk-muted">No players on the roster yet.</p>
        ) : (
          <div className="flex flex-col gap-4">
            {[...byGame.entries()].map(([game, list]) => (
              <Panel key={game} className="p-4">
                <p className="font-sans text-[11px] uppercase tracking-[0.8px] text-bk-muted mb-2">{game}</p>
                <ul>
                  {list.map((r, i) => (
                    <li key={i} className="flex flex-wrap justify-between gap-2 font-sans text-[13px] text-bk-heading py-1.5 border-t border-bk-border first:border-0">
                      <span className="min-w-0 break-words">{r.name}{r.isCaptain ? <span className="text-bk-muted"> · captain</span> : null}</span>
                      <span className="text-bk-muted">{[r.teamName, r.role === "substitute" ? "substitute" : null].filter(Boolean).join(" · ")}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
            ))}
          </div>
        )}
        <p className="font-sans text-[11px] text-bk-muted mt-3">Players appear by their in-game name.</p>
      </section>
    </main>
  );
}
