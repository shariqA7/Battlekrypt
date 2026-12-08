// When a room goes wrong: the organizer missed the window (so the room is reissued with new details and
// a new time) or the room can't happen (cancelled). Both need a reason, which players are told, and a
// reissue keeps the old attempt in the room's history. No team ever has to move: the same room just
// starts again, so everyone in the group simply sees the new time.
import { prisma } from "@/lib/prisma";
import { notifyMany } from "@/lib/services/notifications";
import { entryUserIds } from "@/lib/services/rooms";
import { checkReissue, DEFAULT_EXPIRY_MINUTES, reissueTimesError, type MatchRoomLike } from "@/lib/match-rooms";
import { parseCancelInput, parseReissueInput } from "@/lib/match-room-input";
import type { Fail, OrganizerRoomView, RoomError } from "@/lib/services/match-room-organizer";
import { roomViewFor } from "@/lib/services/match-room-organizer";

export type RecoveryResult = Fail | { error?: undefined; room: OrganizerRoomView };

async function ownedRoom(organizerId: string, matchRoomId: string) {
  const room = await prisma.matchRoom.findUnique({
    where: { id: matchRoomId },
    include: { tournament: { select: { organizerId: true, slug: true, name: true } } },
  });
  return room && room.tournament.organizerId === organizerId ? room : null;
}

// Everyone who plays this room: the group's teams, or every approved team when there are no groups.
async function tellPlayers(
  room: { tournamentId: string; groupId: string | null; name: string | null; number: number; tournament: { slug: string; name: string } },
  n: { type: string; title: string; body: string }
) {
  try {
    const regs = await prisma.registration.findMany({
      where: { tournamentId: room.tournamentId, status: "approved", ...(room.groupId ? { roomId: room.groupId } : {}) },
      select: { id: true },
    });
    const users = [...new Set([...(await entryUserIds(regs.map((r) => r.id))).values()].flat())];
    await notifyMany(users, { ...n, href: `/tournaments/${room.tournament.slug}` });
  } catch (e) {
    console.error("match room notification failed", e);
  }
}

const roomName = (r: { name: string | null; number: number }) => r.name?.trim() || `Room ${r.number}`;

export async function reissueMatchRoom(organizerId: string, actorUserId: string | null, matchRoomId: string, raw: unknown): Promise<RecoveryResult> {
  const room = await ownedRoom(organizerId, matchRoomId);
  if (!room) return { error: "not_found" };

  const parsed = parseReissueInput(raw);
  if (!parsed.ok) return { error: "validation_error", message: parsed.message };
  const d = parsed.data;
  const now = new Date();

  const blocked = checkReissue(room as MatchRoomLike, now);
  if (blocked) return { error: blocked as RoomError };
  const timeProblem = reissueTimesError(now, d.startAt, d.revealAt);
  if (timeProblem === "start_in_past") return { error: "validation_error", message: "The new start time must be in the future." };
  if (timeProblem) return { error: timeProblem };

  const updated = await prisma.$transaction(async (tx) => {
    await tx.matchRoomAttempt.create({
      data: {
        matchRoomId,
        attemptNo: room.attempt,
        startAt: room.startAt,
        roomId: room.roomId,
        roomPassword: room.roomPassword,
        revealAt: room.revealAt,
        expiryMinutes: room.expiryMinutes,
        reason: d.reason,
        createdById: actorUserId,
      },
    });
    return tx.matchRoom.update({
      where: { id: matchRoomId },
      data: {
        attempt: room.attempt + 1,
        startAt: d.startAt,
        revealAt: d.revealAt,
        expiryMinutes: d.expiryMinutes ?? room.expiryMinutes ?? DEFAULT_EXPIRY_MINUTES,
        roomId: d.roomId,
        roomPassword: d.roomPassword,
        credentialsSetAt: now,
        state: "active",
        forfeitReason: null,
      },
    });
  });

  await tellPlayers(room, {
    type: "room_rescheduled",
    title: `${roomName(room)} was rescheduled`,
    body: `${room.tournament.name}: the organizer started this room again. Reason: ${d.reason}. Open the tournament page for the new time.`,
  });
  return { room: roomViewFor(updated, now) };
}

export async function cancelMatchRoom(organizerId: string, matchRoomId: string, raw: unknown): Promise<RecoveryResult> {
  const room = await ownedRoom(organizerId, matchRoomId);
  if (!room) return { error: "not_found" };
  const parsed = parseCancelInput(raw);
  if (!parsed.ok) return { error: "validation_error", message: parsed.message };
  if (room.state !== "active") return { error: "room_closed" };

  const updated = await prisma.matchRoom.update({
    where: { id: matchRoomId },
    data: { state: "forfeited", forfeitReason: parsed.reason },
  });
  await tellPlayers(room, {
    type: "room_cancelled",
    title: `${roomName(room)} was cancelled`,
    body: `${room.tournament.name}: this room won't be played. Reason: ${parsed.reason}.`,
  });
  return { room: roomViewFor(updated, new Date()) };
}

/** The match is over: the room is marked finished and its stored ID and password are deleted. */
export async function endMatchRoom(organizerId: string, matchRoomId: string): Promise<RecoveryResult> {
  const room = await ownedRoom(organizerId, matchRoomId);
  if (!room) return { error: "not_found" };
  if (room.state !== "active") return { error: "room_closed" };
  const updated = await prisma.matchRoom.update({
    where: { id: matchRoomId },
    data: { state: "completed", roomId: null, roomPassword: null, credentialsSetAt: null },
  });
  return { room: roomViewFor(updated, new Date()) };
}

/**
 * How many rooms are open right now (their ID and password are being shown) for a team's group. Used
 * after a team is removed: it has already seen those details, so the organizer should reissue the room.
 */
export async function liveRoomCountForEntry(registrationId: string): Promise<number> {
  const reg = await prisma.registration.findUnique({ where: { id: registrationId }, select: { tournamentId: true, roomId: true } });
  if (!reg) return 0;
  const now = new Date();
  const rooms = await prisma.matchRoom.findMany({
    where: { tournamentId: reg.tournamentId, state: "active", OR: [{ groupId: null }, ...(reg.roomId ? [{ groupId: reg.roomId }] : [])] },
  });
  const { matchRoomPhase } = await import("@/lib/match-rooms");
  return rooms.filter((r) => matchRoomPhase(r, now) === "live").length;
}
