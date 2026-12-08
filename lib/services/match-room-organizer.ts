// The organizer's side of match rooms: add, edit, remove, set every reveal time at once, and list the
// rooms that still need an ID and password. The rules (what may change, and when) are in
// lib/match-rooms.ts; this file checks ownership, looks up maps and groups, and writes.
import { prisma } from "@/lib/prisma";
import { resolvePlan } from "@/lib/plans";
import { assertOrganizerCanAddRoom, PlanLimitError } from "@/lib/services/plan-gates";
import {
  canDeleteRoom, checkReissue, checkRoomEdit, dropUnchanged, expiresAt, hasCredentials, matchRoomPhase, needsDetails,
  DEFAULT_EXPIRY_MINUTES, type MatchRoomLike, type MatchRoomPhase, type RoomEdit, type RuleError,
} from "@/lib/match-rooms";
import { parseBulkReveal, parseRoomInput, type RoomInput } from "@/lib/match-room-input";

export type RoomError =
  | RuleError
  | "not_found"
  | "validation_error"
  | "tournament_closed"
  | "lan_no_room"
  | "map_not_found"
  | "group_not_found"
  | "stage_not_found"
  | "room_opened"
  | "room_limit"
  | "has_results";

export interface Fail {
  error: RoomError;
  message?: string;
}

export interface OrganizerRoomView {
  id: string;
  number: number;
  name: string | null;
  groupId: string | null;
  stageId: string | null;
  mapId: string | null;
  mapName: string | null;
  mapImageUrl: string | null;
  startAt: string;
  revealAt: string | null;
  expiresAt: string | null;
  expiryMinutes: number;
  roomId: string | null;
  roomPassword: string | null;
  state: "active" | "forfeited" | "completed";
  attempt: number;
  phase: MatchRoomPhase;
  needsDetails: boolean;
  canDelete: boolean;
  canReissue: boolean;
  canCancel: boolean;
  canEnd: boolean;
  forfeitReason: string | null;
  reissues: number;
}

const OPEN_STATUSES = ["draft", "published", "registration_open", "registration_closed", "in_progress"] as const;

type RoomRow = {
  id: string; number: number; name: string | null; groupId: string | null; stageId: string | null;
  mapId: string | null; mapName: string | null; mapImageUrl: string | null;
  startAt: Date; revealAt: Date | null; expiryMinutes: number;
  roomId: string | null; roomPassword: string | null;
  state: "active" | "forfeited" | "completed"; attempt: number; forfeitReason: string | null;
};

function toView(r: RoomRow, now: Date): OrganizerRoomView {
  return {
    id: r.id, number: r.number, name: r.name, groupId: r.groupId, stageId: r.stageId,
    mapId: r.mapId, mapName: r.mapName, mapImageUrl: r.mapImageUrl,
    startAt: r.startAt.toISOString(),
    revealAt: r.revealAt?.toISOString() ?? null,
    expiresAt: expiresAt(r)?.toISOString() ?? null,
    expiryMinutes: r.expiryMinutes,
    roomId: r.roomId, roomPassword: r.roomPassword,
    state: r.state, attempt: r.attempt,
    phase: matchRoomPhase(r, now),
    needsDetails: needsDetails(r, now),
    canDelete: canDeleteRoom(r, now),
    canReissue: checkReissue(r, now) === null,
    canCancel: r.state === "active",
    canEnd: r.state === "active" && (matchRoomPhase(r, now) === "live" || matchRoomPhase(r, now) === "expired"),
    forfeitReason: r.forfeitReason,
    reissues: Math.max(0, r.attempt - 1),
  };
}

/** The organizer-facing view of one room (shared with the recovery service). */
export const roomViewFor = (r: RoomRow, now: Date): OrganizerRoomView => toView(r, now);

const PLAN_FIELDS = {
  id: true, planCode: true, planExpiresAt: true, nextPlanCode: true, nextPlanStartsAt: true, nextPlanDays: true,
} as const;

async function ownedTournament(organizerId: string, tournamentId: string) {
  return prisma.tournament.findFirst({
    where: { id: tournamentId, organizerId },
    select: { id: true, name: true, gameId: true, status: true, venueType: true, game: { select: { id: true, name: true } } },
  });
}

type MapFields = { mapId: string | null; mapName: string | null; mapImageUrl: string | null };

async function resolveMap(gameId: string, input: RoomInput): Promise<{ error: RoomError } | ({ error?: undefined } & MapFields)> {
  if (input.mapId) {
    const map = await prisma.tournamentMap.findFirst({ where: { id: input.mapId, gameId } });
    if (!map) return { error: "map_not_found" };
    return { mapId: map.id, mapName: map.name, mapImageUrl: map.imageUrl };
  }
  if (input.customMapName) return { mapId: null, mapName: input.customMapName, mapImageUrl: null };
  // an explicit empty value clears the map
  return { mapId: null, mapName: null, mapImageUrl: null };
}

export type ListResult =
  | Fail
  | {
      error?: undefined;
      data: {
        now: string;
        game: { id: string; name: string };
        venueType: string;
        maps: { id: string; name: string; imageUrl: string | null }[];
        /** Rooms per group the plan allows (null = unlimited). */
        roomLimit: number | null;
        groups: { id: string; label: string; startAt: string | null }[];
        rooms: OrganizerRoomView[];
      };
    };

export async function listRoomsForOrganizer(organizerId: string, tournamentId: string): Promise<ListResult> {
  const t = await ownedTournament(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  const now = new Date();
  const profile = await prisma.organizerProfile.findUnique({ where: { id: organizerId }, select: PLAN_FIELDS });
  if (!profile) return { error: "not_found" };
  const { limits } = await resolvePlan("organizer", profile);
  const [rooms, groups, maps] = await Promise.all([
    prisma.matchRoom.findMany({ where: { tournamentId }, orderBy: [{ startAt: "asc" }, { number: "asc" }] }),
    prisma.tournamentRoom.findMany({ where: { tournamentId }, orderBy: { number: "asc" }, select: { id: true, number: true, name: true, startAt: true } }),
    prisma.tournamentMap.findMany({ where: { gameId: t.gameId }, orderBy: { name: "asc" }, select: { id: true, name: true, imageUrl: true } }),
  ]);
  return {
    data: {
      now: now.toISOString(),
      game: t.game,
      venueType: t.venueType,
      maps,
      roomLimit: limits.maxRoomsPerGroup,
      groups: groups.map((g) => ({ id: g.id, label: g.name?.trim() || `Group ${g.number}`, startAt: g.startAt?.toISOString() ?? null })),
      rooms: rooms.map((r) => toView(r, now)),
    },
  };
}

export type RoomResult = Fail | { error?: undefined; room: OrganizerRoomView };

export async function createMatchRoom(organizerId: string, tournamentId: string, raw: unknown): Promise<RoomResult> {
  const t = await ownedTournament(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  if (!(OPEN_STATUSES as readonly string[]).includes(t.status)) return { error: "tournament_closed" };
  if (t.venueType === "lan") return { error: "lan_no_room" };

  const parsed = parseRoomInput(raw, "create");
  if (!parsed.ok) return { error: "validation_error", message: parsed.message };
  const input = parsed.data;
  const now = new Date();
  const startAt = input.startAt!;
  if (startAt <= now) return { error: "validation_error", message: "The start time must be in the future." };
  if (input.revealAt) {
    if (input.revealAt <= now) return { error: "reveal_in_past" };
    if (input.revealAt > startAt) return { error: "reveal_after_start" };
  }

  if (input.groupId) {
    const g = await prisma.tournamentRoom.findFirst({ where: { id: input.groupId, tournamentId }, select: { id: true } });
    if (!g) return { error: "group_not_found" };
  }
  if (input.stageId) {
    const st = await prisma.stage.findFirst({ where: { id: input.stageId, tournamentId }, select: { id: true } });
    if (!st) return { error: "stage_not_found" };
  }
  // The plan caps how many rooms one group (or one session without groups) may have.
  const profile = await prisma.organizerProfile.findUnique({ where: { id: organizerId }, select: PLAN_FIELDS });
  if (!profile) return { error: "not_found" };
  try {
    await assertOrganizerCanAddRoom(profile, { tournamentId, groupId: input.groupId ?? null });
  } catch (e) {
    if (e instanceof PlanLimitError) return { error: "room_limit", message: e.message };
    throw e;
  }

  const resolvedMap = await resolveMap(t.gameId, input);
  if (resolvedMap.error) return { error: resolvedMap.error };
  const { mapId, mapName, mapImageUrl } = resolvedMap;

  const last = await prisma.matchRoom.aggregate({
    where: { tournamentId, groupId: input.groupId ?? null },
    _max: { number: true },
  });
  const roomId = input.roomId ?? null;
  const roomPassword = input.roomPassword ?? null;
  const created = await prisma.matchRoom.create({
    data: {
      tournamentId,
      groupId: input.groupId ?? null,
      stageId: input.stageId ?? null,
      number: (last._max.number ?? 0) + 1,
      name: input.name ?? null,
      mapId,
      mapName,
      mapImageUrl,
      startAt,
      revealAt: input.revealAt ?? null,
      expiryMinutes: input.expiryMinutes ?? DEFAULT_EXPIRY_MINUTES,
      roomId,
      roomPassword,
      credentialsSetAt: hasCredentials({ roomId, roomPassword }) ? now : null,
    },
  });
  return { room: toView(created, now) };
}

export async function updateMatchRoom(organizerId: string, matchRoomId: string, raw: unknown): Promise<RoomResult> {
  const room = await prisma.matchRoom.findUnique({
    where: { id: matchRoomId },
    include: { tournament: { select: { organizerId: true, gameId: true } } },
  });
  if (!room || room.tournament.organizerId !== organizerId) return { error: "not_found" };

  const parsed = parseRoomInput(raw, "update");
  if (!parsed.ok) return { error: "validation_error", message: parsed.message };
  const input = parsed.data;
  const now = new Date();
  if (room.state !== "active") return { error: "room_closed" };

  // Map: a change is a different listed map, a typed-in name, or clearing it.
  let mapPatch: MapFields | null = null;
  if (input.mapId !== undefined || input.customMapName !== undefined) {
    const resolved = await resolveMap(room.tournament.gameId, input);
    if (resolved.error) return { error: resolved.error };
    if (resolved.mapId !== room.mapId || resolved.mapName !== room.mapName) {
      mapPatch = { mapId: resolved.mapId, mapName: resolved.mapName, mapImageUrl: resolved.mapImageUrl };
    }
  }

  const edit = dropUnchanged(room, {
    roomId: input.roomId,
    roomPassword: input.roomPassword,
    revealAt: input.revealAt,
    expiryMinutes: input.expiryMinutes,
    startAt: input.startAt,
    mapChanged: undefined,
  });
  if (mapPatch) edit.mapChanged = true;
  if (edit.startAt && edit.startAt <= now) return { error: "validation_error", message: "The start time must be in the future." };

  const ruleFields = Object.values(edit).some((v) => v !== undefined);
  if (ruleFields) {
    const broken = checkRoomEdit(room as MatchRoomLike, edit, now);
    if (broken) return { error: broken };
  }

  const nextId = edit.roomId !== undefined ? edit.roomId : room.roomId;
  const nextPw = edit.roomPassword !== undefined ? edit.roomPassword : room.roomPassword;
  const hadCreds = hasCredentials(room);
  const hasNow = hasCredentials({ roomId: nextId, roomPassword: nextPw });

  const updated = await prisma.matchRoom.update({
    where: { id: matchRoomId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(mapPatch ?? {}),
      ...(edit.startAt ? { startAt: edit.startAt } : {}),
      ...(edit.revealAt !== undefined ? { revealAt: edit.revealAt } : {}),
      ...(edit.expiryMinutes !== undefined ? { expiryMinutes: edit.expiryMinutes } : {}),
      ...(edit.roomId !== undefined ? { roomId: edit.roomId } : {}),
      ...(edit.roomPassword !== undefined ? { roomPassword: edit.roomPassword } : {}),
      ...(hasNow && !hadCreds ? { credentialsSetAt: now } : {}),
      ...(!hasNow && hadCreds ? { credentialsSetAt: null } : {}),
    },
  });
  return { room: toView(updated, now) };
}

export async function deleteMatchRoom(organizerId: string, matchRoomId: string): Promise<Fail | { error?: undefined; ok: true }> {
  const room = await prisma.matchRoom.findUnique({
    where: { id: matchRoomId },
    include: { tournament: { select: { organizerId: true } } },
  });
  if (!room || room.tournament.organizerId !== organizerId) return { error: "not_found" };
  if (!canDeleteRoom(room, new Date())) return { error: "room_opened" };
  if ((await prisma.matchResult.count({ where: { matchRoomId } })) > 0) return { error: "has_results" };
  await prisma.matchRoom.delete({ where: { id: matchRoomId } });
  return { ok: true };
}

export interface BulkSkip { id: string; number: number; name: string | null; reason: RuleError }
export type BulkResult = Fail | { error?: undefined; updated: number; skipped: BulkSkip[] };

/**
 * Sets the reveal time of many rooms in one go: an exact time for all of them, or N minutes before
 * each room's own start. Each room still obeys the reveal-time rules; the ones that can't move are
 * reported back instead of failing the whole request.
 */
export async function bulkSetRevealTime(organizerId: string, tournamentId: string, raw: unknown): Promise<BulkResult> {
  const t = await ownedTournament(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  if (!(OPEN_STATUSES as readonly string[]).includes(t.status)) return { error: "tournament_closed" };

  const parsed = parseBulkReveal(raw);
  if (!parsed.ok) return { error: "validation_error", message: parsed.message };

  const now = new Date();
  const rooms = await prisma.matchRoom.findMany({
    where: { tournamentId, state: "active", ...(parsed.groupId ? { groupId: parsed.groupId } : {}) },
    orderBy: [{ startAt: "asc" }, { number: "asc" }],
  });

  let updated = 0;
  const skipped: BulkSkip[] = [];
  for (const room of rooms) {
    const target = parsed.revealAt ?? new Date(room.startAt.getTime() - parsed.minutesBeforeStart! * 60_000);
    if (room.revealAt && room.revealAt.getTime() === target.getTime()) continue; // already that time
    const broken = checkRoomEdit(room as MatchRoomLike, { revealAt: target }, now);
    if (broken) {
      skipped.push({ id: room.id, number: room.number, name: room.name, reason: broken });
      continue;
    }
    await prisma.matchRoom.update({ where: { id: room.id }, data: { revealAt: target } });
    updated++;
  }
  return { updated, skipped };
}

export interface NeedsDetailsRow {
  id: string;
  number: number;
  name: string | null;
  tournamentId: string;
  tournamentName: string;
  startAt: string;
  revealAt: string | null;
  phase: MatchRoomPhase;
  missing: "both" | "id" | "password";
}

/** Rooms across the organizer's events that still need an ID or password, most urgent first. */
export async function roomsNeedingDetails(organizerId: string, limit = 12): Promise<NeedsDetailsRow[]> {
  const now = new Date();
  const rows = await prisma.matchRoom.findMany({
    where: {
      state: "active",
      OR: [{ roomId: null }, { roomPassword: null }],
      startAt: { gte: new Date(now.getTime() - 2 * 3600_000) },
      tournament: { organizerId, status: { in: [...OPEN_STATUSES] } },
    },
    include: { tournament: { select: { id: true, name: true } } },
    take: 200,
  });
  return rows
    .filter((r) => needsDetails(r, now))
    .sort((a, b) => {
      const ka = (a.revealAt ?? a.startAt).getTime();
      const kb = (b.revealAt ?? b.startAt).getTime();
      return ka - kb;
    })
    .slice(0, limit)
    .map((r) => ({
      id: r.id,
      number: r.number,
      name: r.name,
      tournamentId: r.tournament.id,
      tournamentName: r.tournament.name,
      startAt: r.startAt.toISOString(),
      revealAt: r.revealAt?.toISOString() ?? null,
      phase: matchRoomPhase(r, now),
      missing: !r.roomId && !r.roomPassword ? "both" : !r.roomId ? "id" : "password",
    }));
}

export type { RoomEdit };
