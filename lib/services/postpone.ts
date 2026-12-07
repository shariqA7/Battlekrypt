// Postponing a tournament or session: the whole event moves later by the same amount, the people who
// signed up are told why, and rooms lose the ID and password they had (those were for the old time).
// For a scrim series the organizer can also move the later sessions by the same amount.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { notifyMany } from "@/lib/services/notifications";
import { entryUserIds } from "@/lib/services/rooms";
import { hasCredentials } from "@/lib/match-rooms";
import { parsePostponeInput, postponeDelta, shiftBy, shiftedRoomTimes, shiftMaybe } from "@/lib/postpone";

export type PostponeError = "not_found" | "closed" | "no_start" | "validation_error" | "not_later" | "in_past" | "too_far" | "start_taken";

export interface Fail {
  error: PostponeError;
  message?: string;
}

export type PostponeResult =
  | Fail
  | { error?: undefined; moved: number; rooms: number; clearedDetails: number; newStartAt: string };

type Tx = Prisma.TransactionClient;

// Moves one tournament and everything that hangs off its start time. Returns what changed.
async function shiftOne(tx: Tx, id: string, oldStart: Date, deltaMs: number, reason: string, now: Date, actor: string | null, shiftedWithId: string | null) {
  const t = await tx.tournament.findUniqueOrThrow({ where: { id }, select: { checkInOpensAt: true, checkInClosesAt: true } });
  const newStart = shiftBy(oldStart, deltaMs);
  await tx.tournament.update({
    where: { id },
    data: { startAt: newStart, checkInOpensAt: shiftMaybe(t.checkInOpensAt, deltaMs), checkInClosesAt: shiftMaybe(t.checkInClosesAt, deltaMs) },
  });

  // Stages (the older per-stage room details): times move, and details given for the old time are cleared.
  const stages = await tx.stage.findMany({ where: { tournamentId: id } });
  for (const s of stages) {
    await tx.stage.update({
      where: { id: s.id },
      data: {
        startAt: shiftMaybe(s.startAt, deltaMs),
        roomRevealAt: shiftMaybe(s.roomRevealAt, deltaMs),
        checkInOpensAt: shiftMaybe(s.checkInOpensAt, deltaMs),
        checkInClosesAt: shiftMaybe(s.checkInClosesAt, deltaMs),
        roomId: null,
        roomPassword: null,
      },
    });
  }

  const groups = await tx.tournamentRoom.findMany({ where: { tournamentId: id, startAt: { not: null } } });
  for (const g of groups) await tx.tournamentRoom.update({ where: { id: g.id }, data: { startAt: shiftBy(g.startAt!, deltaMs) } });

  // Match rooms: start and reveal move together; a room that had details loses them (kept in its history).
  const rooms = await tx.matchRoom.findMany({ where: { tournamentId: id, state: "active" } });
  let cleared = 0;
  for (const r of rooms) {
    const times = shiftedRoomTimes(r, deltaMs, now);
    if (hasCredentials(r)) {
      cleared++;
      await tx.matchRoomAttempt.create({
        data: {
          matchRoomId: r.id, attemptNo: r.attempt, startAt: r.startAt, roomId: r.roomId, roomPassword: r.roomPassword,
          revealAt: r.revealAt, expiryMinutes: r.expiryMinutes, reason: `Postponed: ${reason}`, createdById: actor,
        },
      });
      await tx.matchRoom.update({
        where: { id: r.id },
        data: { ...times, roomId: null, roomPassword: null, credentialsSetAt: null, attempt: r.attempt + 1 },
      });
    } else {
      await tx.matchRoom.update({ where: { id: r.id }, data: times });
    }
  }

  await tx.tournamentPostponement.create({
    data: { tournamentId: id, fromStartAt: oldStart, toStartAt: newStart, reason, shiftedWithId, createdById: actor },
  });
  return { rooms: rooms.length, cleared };
}

export async function postponeTournament(organizerId: string, actorUserId: string | null, tournamentId: string, raw: unknown): Promise<PostponeResult> {
  const t = await prisma.tournament.findFirst({
    where: { id: tournamentId, organizerId },
    select: { id: true, name: true, slug: true, status: true, startAt: true, seriesId: true },
  });
  if (!t) return { error: "not_found" };
  if (t.status === "completed" || t.status === "cancelled") return { error: "closed" };
  if (!t.startAt) return { error: "no_start", message: "This tournament has no start time to postpone." };

  const parsed = parsePostponeInput(raw);
  if (!parsed.ok) return { error: "validation_error", message: parsed.message };
  const { newStartAt, reason, shiftFollowing } = parsed.data;
  const now = new Date();
  const delta = postponeDelta(t.startAt, newStartAt, now);
  if (!delta.ok) return { error: delta.error };

  const followers =
    shiftFollowing && t.seriesId
      ? await prisma.tournament.findMany({
          where: { seriesId: t.seriesId, startAt: { gt: t.startAt }, status: { notIn: ["cancelled", "completed"] } },
          orderBy: { startAt: "desc" }, // latest first, so no two sessions ever briefly share a time
          select: { id: true, name: true, slug: true, startAt: true },
        })
      : [];

  let totals = { rooms: 0, cleared: 0 };
  try {
    await prisma.$transaction(
      async (tx) => {
        for (const f of followers) {
          const r = await shiftOne(tx, f.id, f.startAt!, delta.deltaMs, reason, now, actorUserId, t.id);
          totals = { rooms: totals.rooms + r.rooms, cleared: totals.cleared + r.cleared };
        }
        const r = await shiftOne(tx, t.id, t.startAt!, delta.deltaMs, reason, now, actorUserId, null);
        totals = { rooms: totals.rooms + r.rooms, cleared: totals.cleared + r.cleared };
      },
      { timeout: 30_000, maxWait: 10_000 }
    );
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return {
        error: "start_taken",
        message: "Another session in this series already starts at that time. Pick another time, or move the later sessions too.",
      };
    }
    throw e;
  }

  // Tell everyone who signed up (including the waiting list), once the move is saved.
  try {
    for (const ev of [{ id: t.id, name: t.name, slug: t.slug }, ...followers]) {
      const regs = await prisma.registration.findMany({
        where: { tournamentId: ev.id, status: { in: ["approved", "pending", "waitlisted"] } },
        select: { id: true },
      });
      const users = [...new Set([...(await entryUserIds(regs.map((r) => r.id))).values()].flat())];
      await notifyMany(users, {
        type: "tournament_postponed",
        title: `${ev.name} was postponed`,
        body: `The organizer moved it to a later time. Reason: ${reason}. Open the tournament page for the new time.`,
        href: `/tournaments/${ev.slug}`,
      });
    }
  } catch (e) {
    console.error("postponeTournament: notifying failed", e);
  }

  return { moved: 1 + followers.length, rooms: totals.rooms, clearedDetails: totals.cleared, newStartAt: newStartAt.toISOString() };
}

export interface PostponementNotice {
  fromStartAt: string;
  toStartAt: string;
  reason: string;
}

/** The latest postponement, only while it still describes the event's current start time. */
export async function getPostponementNotice(tournamentId: string, currentStartAt: Date | null): Promise<PostponementNotice | null> {
  if (!currentStartAt) return null;
  const last = await prisma.tournamentPostponement.findFirst({ where: { tournamentId }, orderBy: { createdAt: "desc" } });
  if (!last || last.toStartAt.getTime() !== currentStartAt.getTime()) return null;
  return { fromStartAt: last.fromStartAt.toISOString(), toStartAt: last.toStartAt.toISOString(), reason: last.reason };
}
