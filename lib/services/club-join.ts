// Club join links. The owner makes a link; whoever opens it signs in (or creates an account) and joins the roster.
// Joining goes through sendInvite + acceptInvite, so every club-plan limit and game roster rule applies exactly
// as it does for an invitation. A link only saves the owner from searching for each player.

import { prisma } from "@/lib/prisma";
import type { ClubRosterRole } from "@prisma/client";
import { acceptInvite, getPlayerMembership, sendInvite, CLUB_ERRORS, type ClubErrorCode } from "@/lib/services/club-roster";
import { LINK_STATE_MESSAGE, MAX_ACTIVE_LINKS, cleanLinkOptions, isJoinCode, linkState, newJoinCode } from "@/lib/club-join";

type Fail = { error: string; message: string; status: number };
const fail = (error: string, message: string, status = 409): Fail => ({ error, message, status });

function clubFail(code: ClubErrorCode, message?: string): Fail {
  const e = CLUB_ERRORS[code];
  return fail(code, message ?? e.message, e.status);
}

interface ClubRow { id: string; clubName: string; status: string; subscriptionPlanCode: string; planExpiresAt: Date | null }

// ---------------- the owner manages links ----------------

export async function createJoinLink(
  club: ClubRow,
  input: { teamId?: string | null; gameId?: string | null; role?: string; expiresInDays?: unknown; maxUses?: unknown }
) {
  const opts = cleanLinkOptions(input);
  if (!opts.ok) return fail("validation_error", opts.message, 400);
  const role: ClubRosterRole = input.role === "substitute" ? "substitute" : "player";

  let gameId = input.gameId ?? null;
  let teamId: string | null = null;
  if (input.teamId) {
    const team = await prisma.clubTeam.findUnique({ where: { id: input.teamId }, select: { id: true, clubId: true, gameId: true } });
    if (!team || team.clubId !== club.id) return clubFail("team_not_found");
    teamId = team.id;
    gameId = team.gameId;
  } else {
    if (role === "substitute") return clubFail("substitute_needs_team");
    if (!gameId) return fail("validation_error", "Choose a team, or a game for solo players.", 400);
    const game = await prisma.game.findFirst({ where: { id: gameId, isApproved: true }, select: { id: true } });
    if (!game) return clubFail("game_not_found");
  }

  const now = new Date();
  const active = await prisma.clubJoinLink.count({ where: { clubId: club.id, revokedAt: null, expiresAt: { gt: now } } });
  if (active >= MAX_ACTIVE_LINKS) return fail("too_many_links", `You can have ${MAX_ACTIVE_LINKS} active links at once. Switch one off first.`, 409);

  const link = await prisma.clubJoinLink.create({
    data: {
      clubId: club.id,
      code: newJoinCode(),
      gameId: gameId as string,
      teamId,
      role,
      expiresAt: new Date(now.getTime() + opts.expiresInDays * 86_400_000),
      maxUses: opts.maxUses,
    },
  });
  return { data: { id: link.id, code: link.code } };
}

export async function listJoinLinks(clubId: string) {
  const rows = await prisma.clubJoinLink.findMany({ where: { clubId }, orderBy: { createdAt: "desc" }, take: 50 });
  const teamIds = [...new Set(rows.map((r) => r.teamId).filter((x): x is string => !!x))];
  const gameIds = [...new Set(rows.map((r) => r.gameId))];
  const [teams, games] = await Promise.all([
    teamIds.length ? prisma.clubTeam.findMany({ where: { id: { in: teamIds } }, select: { id: true, name: true } }) : [],
    prisma.game.findMany({ where: { id: { in: gameIds } }, select: { id: true, name: true } }),
  ]);
  const now = new Date();
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    state: linkState(r, now),
    role: r.role,
    teamName: teams.find((t) => t.id === r.teamId)?.name ?? null,
    gameName: games.find((g) => g.id === r.gameId)?.name ?? "Game",
    uses: r.uses,
    maxUses: r.maxUses,
    expiresAt: r.expiresAt.toISOString(),
  }));
}

export async function revokeJoinLink(clubId: string, linkId: string) {
  const r = await prisma.clubJoinLink.updateMany({ where: { id: linkId, clubId, revokedAt: null }, data: { revokedAt: new Date() } });
  return r.count === 1 ? { data: { id: linkId } } : fail("not_found", "Link not found.", 404);
}

// ---------------- the player opens the link ----------------

export async function getJoinPreview(code: string, playerId?: string | null) {
  if (!isJoinCode(code)) return null;
  const link = await prisma.clubJoinLink.findUnique({ where: { code } });
  if (!link) return null;
  const club = await prisma.clubProfile.findUnique({ where: { id: link.clubId }, select: { id: true, clubName: true, logoUrl: true, status: true } });
  if (!club) return null;
  const [game, team] = await Promise.all([
    prisma.game.findUnique({ where: { id: link.gameId }, select: { name: true } }),
    link.teamId ? prisma.clubTeam.findUnique({ where: { id: link.teamId }, select: { name: true } }) : null,
  ]);
  let state: ReturnType<typeof linkState> | "club_inactive" = linkState(link, new Date());
  if (club.status !== "approved") state = "club_inactive";

  let alreadyHere = false;
  let currentClubName: string | null = null;
  if (playerId) {
    const m = await getPlayerMembership(playerId);
    if (m?.clubId === club.id) alreadyHere = true;
    else if (m) currentClubName = m.club.clubName;
  }
  return {
    state,
    message: state === "ok" ? null : state === "club_inactive" ? "This club isn't active right now." : LINK_STATE_MESSAGE[state],
    club: { id: club.id, name: club.clubName, logoUrl: club.logoUrl },
    gameName: game?.name ?? "Game",
    teamName: team?.name ?? null,
    role: link.role as "player" | "substitute",
    alreadyHere,
    currentClubName,
  };
}

/**
 * One join at a time per team (or per game for solo spots). A shared link can bring several people at once, and the
 * roster limit (for example PUBG Mobile: 4 players + 2 substitutes) is checked by counting the roster, so without this
 * two people could both be told there is room for the last place. The lock is only a mutex: the join itself runs on
 * its own connections, and the lock is released when this transaction ends.
 */
async function withSpotLock<T>(clubId: string, spot: { gameId: string; teamId: string | null }, fn: () => Promise<T>): Promise<T> {
  const key = `clubspot:${spot.teamId ?? `${clubId}:${spot.gameId}`}`;
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
      return fn();
    },
    { timeout: 20_000, maxWait: 10_000 }
  );
}

/** Put a player on the roster through the normal invite rules. Used by the link and by the owner's "join my own team". */
async function joinThroughInvite(club: ClubRow, playerId: string, spot: { gameId: string; teamId: string | null; role: ClubRosterRole }) {
  return withSpotLock(club.id, spot, () => joinThroughInviteLocked(club, playerId, spot));
}

async function joinThroughInviteLocked(club: ClubRow, playerId: string, spot: { gameId: string; teamId: string | null; role: ClubRosterRole }) {
  // An invitation already waiting for this player is simply the one that gets accepted.
  const waiting = await prisma.clubInvite.findFirst({ where: { clubId: club.id, playerId, status: "pending", gameId: spot.gameId, teamId: spot.teamId, role: spot.role }, select: { id: true } });
  let inviteId = waiting?.id ?? null;
  let created = false;
  if (!inviteId) {
    const sent = await sendInvite(club, { playerId, gameId: spot.gameId, teamId: spot.teamId, role: spot.role });
    if ("error" in sent) return clubFail(sent.error as ClubErrorCode, sent.message);
    inviteId = sent.data.id;
    created = true;
  }
  const accepted = await acceptInvite(playerId, inviteId);
  if ("error" in accepted) {
    if (created) await prisma.clubInvite.updateMany({ where: { id: inviteId, status: "pending" }, data: { status: "cancelled", respondedAt: new Date() } });
    return clubFail(accepted.error as ClubErrorCode, accepted.message);
  }
  return { data: { clubId: club.id, clubName: club.clubName } };
}

export async function joinViaLink(code: string, playerId: string, confirmLeave: boolean) {
  if (!isJoinCode(code)) return fail("not_found", "This link isn't valid.", 404);
  const link = await prisma.clubJoinLink.findUnique({ where: { code } });
  if (!link) return fail("not_found", "This link isn't valid.", 404);
  const state = linkState(link, new Date());
  if (state !== "ok") return fail(`link_${state}`, LINK_STATE_MESSAGE[state]);
  const club = await prisma.clubProfile.findUnique({ where: { id: link.clubId }, select: { id: true, clubName: true, status: true, subscriptionPlanCode: true, planExpiresAt: true } });
  if (!club || club.status !== "approved") return clubFail("club_not_approved");

  const m = await getPlayerMembership(playerId);
  if (m?.clubId === club.id) return clubFail("already_on_roster", "You're already on this club's roster.");
  // Joining another club takes the player off their current roster (one club per person). Never do that silently.
  if (m && !confirmLeave) {
    return fail("would_leave_club", `You're on ${m.club.clubName}'s roster. Joining this club takes you off it. Confirm to continue.`, 409);
  }

  // Reserve one use first, so two people can't both take the last one.
  const reserved = await prisma.clubJoinLink.updateMany({
    where: { id: link.id, revokedAt: null, expiresAt: { gt: new Date() }, uses: { lt: link.maxUses } },
    data: { uses: { increment: 1 } },
  });
  if (reserved.count !== 1) return fail("link_used_up", LINK_STATE_MESSAGE.used_up);

  const result = await joinThroughInvite(club, playerId, { gameId: link.gameId, teamId: link.teamId, role: link.role });
  if ("error" in result) {
    await prisma.clubJoinLink.updateMany({ where: { id: link.id, uses: { gt: 0 } }, data: { uses: { decrement: 1 } } });
    return result;
  }
  return result;
}

/** The owner plays too: put the owner's own player profile on a team of the club (he can then be captain). */
export async function joinOwnClub(club: ClubRow, playerId: string, input: { teamId?: string | null; gameId?: string | null; role?: string }) {
  const role: ClubRosterRole = input.role === "substitute" ? "substitute" : "player";
  let gameId = input.gameId ?? null;
  let teamId: string | null = null;
  if (input.teamId) {
    const team = await prisma.clubTeam.findUnique({ where: { id: input.teamId }, select: { id: true, clubId: true, gameId: true } });
    if (!team || team.clubId !== club.id) return clubFail("team_not_found");
    teamId = team.id;
    gameId = team.gameId;
  } else if (role === "substitute") {
    return clubFail("substitute_needs_team");
  }
  if (!gameId) return fail("validation_error", "Choose a team, or a game for solo players.", 400);
  // The owner already on another club's roster must say so first: same one-club rule as everyone.
  const m = await getPlayerMembership(playerId);
  if (m?.clubId === club.id) return clubFail("already_on_roster", "You're already on your own roster.");
  if (m) return fail("would_leave_club", `You're on ${m.club.clubName}'s roster. Leave it first from your player dashboard.`, 409);
  return joinThroughInvite(club, playerId, { gameId, teamId, role });
}
