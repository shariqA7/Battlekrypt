// The public club page: roster (in-game names only), teams and rankings per game, tournament record and
// trophies, plus the paid extras (banner, About, social links, accent color, pinned trophies).
// Everything competitive is the same for every club. Only the extras depend on the plan.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getClubLimits } from "@/lib/club-limits";
import { cleanExtras, cleanSocialUrl, isAccentColor, pickInGameName, SOCIAL_PLATFORMS, type ExtrasInput, type NameSighting, type SocialPlatform } from "@/lib/club-profile";

export interface Trophy {
  tournamentId: string;
  slug: string;
  name: string;
  gameName: string;
  tier: string;
  at: Date | null;
}

export async function listClubTrophies(clubId: string): Promise<Trophy[]> {
  const rows = await prisma.registration.findMany({
    where: { status: "approved", placement: 1, teamEntry: { clubId }, tournament: { status: "completed" } },
    select: { tournament: { select: { id: true, slug: true, name: true, competitiveTier: true, completedAt: true, startAt: true, game: { select: { name: true } } } } },
    orderBy: { registeredAt: "desc" },
    take: 200,
  });
  const seen = new Set<string>();
  const out: Trophy[] = [];
  for (const r of rows) {
    if (seen.has(r.tournament.id)) continue; // a club with two teams in one event wins it once
    seen.add(r.tournament.id);
    out.push({ tournamentId: r.tournament.id, slug: r.tournament.slug, name: r.tournament.name, gameName: r.tournament.game.name, tier: r.tournament.competitiveTier, at: r.tournament.completedAt ?? r.tournament.startAt });
  }
  return out;
}

export async function getPublicClub(clubId: string) {
  const club = await prisma.clubProfile.findUnique({
    where: { id: clubId },
    select: {
      id: true, clubName: true, logoUrl: true, status: true, subscriptionPlanCode: true, planExpiresAt: true, createdAt: true,
      bannerUrl: true, bio: true, socialLinks: true, accentColor: true, pinnedTournamentIds: true,
    },
  });
  if (!club || club.status !== "approved") return null;
  const limits = await getClubLimits(club);
  const enhanced = (limits as { enhancedProfile?: boolean }).enhancedProfile === true;

  const [teams, roster, trophies, record] = await Promise.all([
    prisma.clubTeam.findMany({ where: { clubId }, select: { id: true, name: true, rating: true, coachName: true, gameId: true, game: { select: { name: true } } }, orderBy: [{ rating: "desc" }] }),
    prisma.clubRoster.findMany({
      where: { clubId },
      select: { playerId: true, gameId: true, teamId: true, role: true, isCaptain: true, player: { select: { username: true } }, game: { select: { name: true } } },
      orderBy: { joinedAt: "asc" },
    }),
    listClubTrophies(clubId),
    prisma.registration.findMany({
      where: { status: "approved", teamEntry: { clubId }, tournament: { status: "completed" }, placement: { not: null } },
      select: { placement: true, tournamentId: true },
      take: 1000,
    }),
  ]);

  // In-game names: the newest one each player used in a tournament of that game.
  const playerIds = roster.map((r) => r.playerId);
  const [memberNames, soloNames] = playerIds.length
    ? await Promise.all([
        prisma.teamMember.findMany({
          where: { playerId: { in: playerIds }, inGameName: { not: null } },
          select: { playerId: true, inGameName: true, teamEntry: { select: { tournament: { select: { gameId: true, startAt: true, createdAt: true } } } } },
          take: 2000,
        }),
        prisma.registration.findMany({
          where: { playerId: { in: playerIds }, inGameName: { not: null } },
          select: { playerId: true, inGameName: true, tournament: { select: { gameId: true, startAt: true, createdAt: true } } },
          take: 2000,
        }),
      ])
    : [[], []];
  const sightings: NameSighting[] = [
    ...memberNames.map((m) => ({ playerId: m.playerId, gameId: m.teamEntry.tournament.gameId, name: m.inGameName, at: m.teamEntry.tournament.startAt ?? m.teamEntry.tournament.createdAt })),
    ...soloNames.filter((s) => s.playerId).map((s) => ({ playerId: s.playerId as string, gameId: s.tournament.gameId, name: s.inGameName, at: s.tournament.startAt ?? s.tournament.createdAt })),
  ];
  const teamName = new Map(teams.map((t) => [t.id, t.name]));

  const finished = new Map<string, number>();
  for (const r of record) if (r.placement != null) finished.set(r.tournamentId, Math.min(finished.get(r.tournamentId) ?? 99, r.placement));
  const placements = [...finished.values()];

  const games = new Map<string, { gameId: string; gameName: string; totalRating: number; teams: { name: string; rating: number; coachName: string | null }[] }>();
  for (const t of teams) {
    const g = games.get(t.gameId) ?? { gameId: t.gameId, gameName: t.game.name, totalRating: 0, teams: [] };
    g.totalRating += t.rating;
    g.teams.push({ name: t.name, rating: t.rating, coachName: t.coachName });
    games.set(t.gameId, g);
  }

  // Pinned trophies first (paid only), the rest newest first.
  const pinned = enhanced ? club.pinnedTournamentIds : [];
  const shelf = [...trophies].sort((a, b) => {
    const pa = pinned.indexOf(a.tournamentId), pb = pinned.indexOf(b.tournamentId);
    if (pa !== -1 || pb !== -1) return (pa === -1 ? 99 : pa) - (pb === -1 ? 99 : pb);
    return (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0);
  });

  const links: { platform: SocialPlatform; url: string }[] = [];
  if (enhanced && club.socialLinks && typeof club.socialLinks === "object") {
    for (const p of SOCIAL_PLATFORMS) {
      const url = cleanSocialUrl(p, (club.socialLinks as Record<string, unknown>)[p]);
      if (url) links.push({ platform: p, url });
    }
  }

  return {
    id: club.id,
    name: club.clubName,
    logoUrl: club.logoUrl,
    since: club.createdAt,
    enhanced,
    banner: enhanced ? club.bannerUrl : null,
    bio: enhanced ? club.bio : null,
    accent: enhanced && isAccentColor(club.accentColor) ? club.accentColor : null,
    links,
    record: { tournaments: placements.length, wins: placements.filter((p) => p === 1).length, podiums: placements.filter((p) => p <= 3).length },
    games: [...games.values()],
    trophies: shelf.slice(0, 12).map((t) => ({ ...t, pinned: pinned.includes(t.tournamentId) })),
    // In-game names only. No account ids and no real names leave this function.
    roster: roster.map((r) => ({
      name: pickInGameName(sightings, r.playerId, r.gameId, r.player.username),
      gameName: r.game.name,
      teamName: r.teamId ? teamName.get(r.teamId) ?? null : null,
      role: r.role as "player" | "substitute",
      isCaptain: r.isCaptain,
    })),
  };
}

// ---------------- the club owner edits the paid extras ----------------

export async function getClubExtras(clubId: string) {
  const club = await prisma.clubProfile.findUnique({
    where: { id: clubId },
    select: { id: true, status: true, subscriptionPlanCode: true, planExpiresAt: true, bannerUrl: true, bio: true, socialLinks: true, accentColor: true, pinnedTournamentIds: true },
  });
  if (!club) return null;
  const limits = await getClubLimits(club);
  return {
    clubId: club.id,
    canEdit: club.status === "approved" && (limits as { enhancedProfile?: boolean }).enhancedProfile === true,
    bannerUrl: club.bannerUrl,
    bio: club.bio,
    socialLinks: (club.socialLinks ?? {}) as Record<string, string>,
    accentColor: club.accentColor,
    pinnedTournamentIds: club.pinnedTournamentIds,
    trophies: await listClubTrophies(club.id),
  };
}

export async function updateClubExtras(clubId: string, input: ExtrasInput): Promise<{ ok: true } | { ok: false; error: string; message: string }> {
  const club = await prisma.clubProfile.findUnique({ where: { id: clubId }, select: { id: true, status: true, subscriptionPlanCode: true, planExpiresAt: true } });
  if (!club) return { ok: false, error: "not_found", message: "Club not found." };
  if (club.status !== "approved") return { ok: false, error: "not_active", message: "This club isn't active." };
  const limits = await getClubLimits(club);
  if ((limits as { enhancedProfile?: boolean }).enhancedProfile !== true) {
    return { ok: false, error: "plan_required", message: "The enhanced club page is part of a paid club plan." };
  }
  const cleaned = cleanExtras(input);
  if (!cleaned.ok) return { ok: false, error: "validation", message: cleaned.message };

  if (cleaned.data.pinnedTournamentIds) {
    const won = new Set((await listClubTrophies(clubId)).map((t) => t.tournamentId));
    if (!cleaned.data.pinnedTournamentIds.every((id) => won.has(id))) {
      return { ok: false, error: "validation", message: "You can only pin tournaments your club has won." };
    }
  }
  const { socialLinks, ...rest } = cleaned.data;
  await prisma.clubProfile.update({
    where: { id: clubId },
    data: { ...rest, ...(socialLinks !== undefined ? { socialLinks: socialLinks === null ? Prisma.DbNull : socialLinks } : {}) },
  });
  return { ok: true };
}
