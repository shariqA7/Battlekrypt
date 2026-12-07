// Who may see a tournament's match rooms and, once the clock says so, their ID and password.
// The list is safe to show a team (no credentials in it). The credentials come only from
// getMatchRoomCredentials, which refuses unless the room is LIVE: after its reveal time and before
// its expiry. So reading the network tab early, or late, shows nothing.
import { prisma } from "@/lib/prisma";
import { checkConsentGate } from "@/lib/services/parental-consent";
import { expiresAt, hasCredentials, matchRoomPhase, roomVisibleToGroup, type MatchRoomPhase } from "@/lib/match-rooms";
import { groupsHiddenFromPlayers } from "@/lib/group-draw";
import { roomLabel } from "@/lib/rooms";

export interface MatchRoomView {
  id: string;
  number: number;
  name: string | null;
  mapName: string | null;
  mapImageUrl: string | null;
  startAt: string;
  state: "active" | "forfeited" | "completed";
  phase: MatchRoomPhase;
  revealAt: string | null;
  expiresAt: string | null;
  /** Whether the organizer has filled in the ID and password (the values themselves are never listed). */
  credentialsSet: boolean;
  attempt: number;
}

export type AccessError =
  | "not_found"
  | "not_registered"
  | "consent_required"
  | "lan_no_room"
  | "not_advanced";

// The viewer's approved registration for a tournament, and the group they play in.
async function viewerFor(tournamentId: string, playerId: string) {
  const registration = await prisma.registration.findFirst({
    where: {
      tournamentId,
      status: "approved",
      OR: [{ playerId }, { teamEntry: { members: { some: { playerId } } } }],
    },
    select: { id: true, roomId: true },
  });
  return registration;
}

type Gate =
  | { error: AccessError; message?: string }
  | { error?: undefined; registration: { id: string; roomId: string | null } };

async function gate(tournamentId: string, playerId: string): Promise<Gate> {
  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    select: { id: true, venueType: true, groupDrawnAt: true, groupsPublishedAt: true },
  });
  if (!tournament) return { error: "not_found" };
  const found = await viewerFor(tournamentId, playerId);
  if (!found) return { error: "not_registered" };
  // A drawn event keeps each team's group (and its rooms) hidden until the organizer announces it.
  const registration = { id: found.id, roomId: groupsHiddenFromPlayers(tournament) ? null : found.roomId };

  const consent = await checkConsentGate(tournamentId, playerId);
  if ("error" in consent) return { error: "consent_required", message: consent.message };

  // LAN events have no room credentials: players check in on site.
  if (tournament.venueType === "lan") return { error: "lan_no_room" };
  return { registration };
}

export type ListResult =
  | { error: AccessError; message?: string }
  | { error?: undefined; data: { now: string; myGroup: string | null; rooms: MatchRoomView[] } };

export async function listMatchRoomsForPlayer(tournamentId: string, playerId: string): Promise<ListResult> {
  const g = await gate(tournamentId, playerId);
  if (g.error) return g;

  const now = new Date();
  const rooms = await prisma.matchRoom.findMany({
    where: { tournamentId },
    orderBy: [{ startAt: "asc" }, { number: "asc" }],
    include: { stage: { select: { restricted: true } } },
  });

  // Rooms of a restricted stage (semis/finals) are only for entries that advanced to it.
  const advanced = new Set(
    (
      await prisma.stageEntry.findMany({
        where: { registrationId: g.registration.id },
        select: { stageId: true },
      })
    ).map((e) => e.stageId)
  );

  const views: MatchRoomView[] = rooms
    .filter((r) => roomVisibleToGroup(r.groupId, g.registration.roomId))
    .filter((r) => !r.stageId || !r.stage?.restricted || advanced.has(r.stageId))
    .map((r) => ({
      id: r.id,
      number: r.number,
      name: r.name,
      mapName: r.mapName,
      mapImageUrl: r.mapImageUrl,
      startAt: r.startAt.toISOString(),
      state: r.state,
      phase: matchRoomPhase(r, now),
      revealAt: r.revealAt?.toISOString() ?? null,
      expiresAt: expiresAt(r)?.toISOString() ?? null,
      credentialsSet: hasCredentials(r),
      attempt: r.attempt,
    }));

  const group = g.registration.roomId
    ? await prisma.tournamentRoom.findUnique({ where: { id: g.registration.roomId }, select: { number: true, name: true } })
    : null;
  // `now` lets the page count down against the server's clock, not the player's.
  return { data: { now: now.toISOString(), myGroup: group ? roomLabel(group) : null, rooms: views } };
}

export type CredentialsResult =
  | { error?: undefined; data: { roomId: string; roomPassword: string; expiresAt: string; now: string } }
  | { error: AccessError; message?: string }
  | { error: "not_live"; phase: MatchRoomPhase; revealAt: string | null; expiresAt: string | null; now: string };

export async function getMatchRoomCredentials(matchRoomId: string, playerId: string): Promise<CredentialsResult> {
  const room = await prisma.matchRoom.findUnique({
    where: { id: matchRoomId },
    include: { stage: { select: { restricted: true } } },
  });
  if (!room) return { error: "not_found" };

  const g = await gate(room.tournamentId, playerId);
  if (g.error) return g;

  // Another group's room looks exactly like a room that doesn't exist.
  if (!roomVisibleToGroup(room.groupId, g.registration.roomId)) return { error: "not_found" };

  if (room.stageId && room.stage?.restricted) {
    const advanced = await prisma.stageEntry.findFirst({
      where: { stageId: room.stageId, registrationId: g.registration.id },
      select: { id: true },
    });
    if (!advanced) return { error: "not_advanced" };
  }

  const now = new Date();
  const phase = matchRoomPhase(room, now);
  const expires = expiresAt(room);
  if (phase !== "live") {
    return {
      error: "not_live",
      phase,
      revealAt: room.revealAt?.toISOString() ?? null,
      expiresAt: expires?.toISOString() ?? null,
      now: now.toISOString(),
    };
  }
  return {
    data: {
      roomId: room.roomId!,
      roomPassword: room.roomPassword!,
      expiresAt: expires!.toISOString(),
      now: now.toISOString(),
    },
  };
}
