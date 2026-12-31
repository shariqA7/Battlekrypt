// A player's own stats. Basics for everyone; the extended view and the CSV export need a plan with
// extendedStats (paid). Only the player themself can read these: the public profile shows none of it.

import { prisma } from "@/lib/prisma";
import { resolvePlan } from "@/lib/plans";
import {
  gameStats, matchesCsv, overall, summaryCsv, tierStats, tournamentsCsv,
  type EntryRow, type ExportKind, type GameStats, type MatchRow, type Overall, type TierStats,
} from "@/lib/player-stats";

type Result<T> = { data: T } | { error: string; message?: string };

const MAX_ENTRIES = 500;

async function loadEntries(playerId: string): Promise<EntryRow[]> {
  const regs = await prisma.registration.findMany({
    where: {
      status: "approved",
      tournament: { status: "completed" },
      OR: [{ playerId }, { teamEntry: { members: { some: { playerId } } } }],
    },
    orderBy: { registeredAt: "desc" },
    take: MAX_ENTRIES,
    select: {
      id: true, playerId: true, placement: true, points: true, teamEntryId: true,
      tournament: {
        select: { id: true, slug: true, name: true, gameId: true, mode: true, competitiveTier: true, type: true, completedAt: true, startAt: true, game: { select: { name: true } } },
      },
      matchResults: { select: { placement: true, kills: true, matchRoom: { select: { id: true, number: true, name: true, startAt: true } } } },
      playerMatchKills: { select: { matchRoomId: true, playerId: true, kills: true } },
    },
  });

  return regs.map((r) => {
    const solo = !r.teamEntryId && r.playerId === playerId;
    const matches: MatchRow[] = r.matchResults
      .map((m) => {
        const rows = r.playerMatchKills.filter((k) => k.matchRoomId === m.matchRoom.id);
        let playerKills: number | null;
        let played = true;
        if (rows.length > 0) {
          // The organizer listed who joined this match: no row for this player means they were absent.
          const mine = rows.find((k) => k.playerId === playerId);
          playerKills = mine ? mine.kills : null;
          played = !!mine;
        } else {
          // Only team totals were entered: exact for a solo player, unknown for a team game.
          playerKills = solo ? m.kills : null;
        }
        return { matchNo: m.matchRoom.number, matchName: m.matchRoom.name, at: m.matchRoom.startAt, placement: m.placement, teamKills: m.kills, playerKills, played };
      })
      .sort((a, b) => (a.matchNo ?? 0) - (b.matchNo ?? 0));
    return {
      registrationId: r.id,
      tournamentId: r.tournament.id,
      slug: r.tournament.slug,
      tournamentName: r.tournament.name,
      gameId: r.tournament.gameId,
      gameName: r.tournament.game.name,
      mode: r.tournament.mode,
      tier: r.tournament.competitiveTier,
      type: r.tournament.type,
      at: r.tournament.completedAt ?? r.tournament.startAt,
      placement: r.placement,
      points: r.points,
      matches,
    };
  });
}

async function ratingMap(playerId: string) {
  const rows = await prisma.playerGameRating.findMany({ where: { playerId }, select: { gameId: true, mode: true, rating: true } });
  return new Map(rows.map((r) => [`${r.gameId}:${r.mode}`, r.rating]));
}

export interface BasicGame {
  gameId: string;
  gameName: string;
  mode: string;
  rating: number | null;
  tournaments: number;
  wins: number;
  podiums: number;
}

export interface MyStats {
  /** Whether this player's plan includes the extended view and the export. */
  extended: boolean;
  overall: Pick<Overall, "tournaments" | "wins" | "podiums">;
  games: BasicGame[];
  more: null | {
    overall: Overall;
    games: GameStats[];
    tiers: TierStats[];
    recentMatches: (MatchRow & { tournamentName: string; slug: string; gameName: string })[];
    ratingHistory: { gameName: string; mode: string; tournamentName: string; before: number; after: number; at: string }[];
  };
}

async function playerPlan(userId: string) {
  const profile = await prisma.playerProfile.findUnique({ where: { userId } });
  if (!profile) return null;
  const plan = await resolvePlan("player", profile);
  return { profile, extended: (plan.limits as { extendedStats?: boolean }).extendedStats === true };
}

export async function getMyStats(userId: string): Promise<MyStats | null> {
  const p = await playerPlan(userId);
  if (!p) return null;
  const [entries, ratings] = await Promise.all([loadEntries(p.profile.id), ratingMap(p.profile.id)]);
  const games = gameStats(entries, ratings);
  const all = overall(entries);
  const basic: BasicGame[] = games.map((g) => ({ gameId: g.gameId, gameName: g.gameName, mode: g.mode, rating: g.rating, tournaments: g.tournaments, wins: g.wins, podiums: g.podiums }));
  const base = { extended: p.extended, overall: { tournaments: all.tournaments, wins: all.wins, podiums: all.podiums }, games: basic };
  if (!p.extended) return { ...base, more: null };

  const recentMatches = entries
    .flatMap((e) => e.matches.map((m) => ({ ...m, tournamentName: e.tournamentName, slug: e.slug, gameName: e.gameName, _t: (m.at ?? e.at)?.getTime() ?? 0 })))
    .sort((a, b) => b._t - a._t)
    .slice(0, 100)
    .map(({ _t, ...m }) => m);

  const changes = await prisma.playerRatingChange.findMany({ where: { playerId: p.profile.id }, orderBy: { createdAt: "asc" }, take: 300 });
  const gameNames = new Map(entries.map((e) => [e.gameId, e.gameName]));
  const missing = [...new Set(changes.map((c) => c.gameId))].filter((id) => !gameNames.has(id));
  if (missing.length) for (const g of await prisma.game.findMany({ where: { id: { in: missing } }, select: { id: true, name: true } })) gameNames.set(g.id, g.name);
  const tourNames = new Map(entries.map((e) => [e.tournamentId, e.tournamentName]));

  return {
    ...base,
    more: {
      overall: all,
      games,
      tiers: tierStats(entries),
      recentMatches,
      ratingHistory: changes.map((c) => ({
        gameName: gameNames.get(c.gameId) ?? "Game",
        mode: c.mode,
        tournamentName: tourNames.get(c.tournamentId) ?? "Tournament",
        before: c.ratingBefore,
        after: c.ratingAfter,
        at: c.createdAt.toISOString(),
      })),
    },
  };
}

export async function exportMyStats(userId: string, kind: ExportKind): Promise<Result<{ csv: string; filename: string }>> {
  const p = await playerPlan(userId);
  if (!p) return { error: "not_found", message: "No player profile." };
  if (!p.extended) return { error: "extended_stats_required", message: "Exporting your stats is part of a paid player plan." };
  const entries = await loadEntries(p.profile.id);
  const stamp = new Date().toISOString().slice(0, 10);
  if (kind === "matches") return { data: { csv: matchesCsv(entries), filename: `battlekrypt-matches-${stamp}.csv` } };
  if (kind === "tournaments") return { data: { csv: tournamentsCsv(entries), filename: `battlekrypt-tournaments-${stamp}.csv` } };
  return { data: { csv: summaryCsv(gameStats(entries, await ratingMap(p.profile.id))), filename: `battlekrypt-summary-${stamp}.csv` } };
}

// ---------------- public profile (anyone may see these) ----------------
// Only the basics, and only from completed tournaments: wins, top-3 finishes and the rating per game.
// The deeper numbers, the match history and the export stay private to the player.

export async function getPublicBasicStats(playerId: string): Promise<{ overall: Pick<Overall, "tournaments" | "wins" | "podiums">; games: BasicGame[] }> {
  const [entries, ratings] = await Promise.all([loadEntries(playerId), ratingMap(playerId)]);
  const all = overall(entries);
  return {
    overall: { tournaments: all.tournaments, wins: all.wins, podiums: all.podiums },
    games: gameStats(entries, ratings)
      .slice(0, 6)
      .map((g) => ({ gameId: g.gameId, gameName: g.gameName, mode: g.mode, rating: g.rating, tournaments: g.tournaments, wins: g.wins, podiums: g.podiums })),
  };
}
