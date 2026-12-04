// A game's official maps (name + image), kept by the admins once for everyone. The organizer's room form
// reads them through listMapsForGame; picking one COPIES its name and image onto the MatchRoom, so
// renaming or deleting a map never changes a session that already used it.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isGameImageUrl } from "@/lib/game-details";
import { removeFromStorage } from "@/lib/services/games-admin";

export type MapError = "validation_error" | "game_not_found" | "duplicate_name" | "not_found";

export const MAP_NAME_MAX = 60;

export function cleanMapName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  return t.length >= 1 && t.length <= MAP_NAME_MAX ? t : null;
}

// Empty string / null clears the image; anything else must be a picture uploaded through the admin
// form (our own game-assets bucket). undefined = invalid.
function cleanImageUrl(v: unknown): string | null | undefined {
  if (v === null || v === "") return null;
  return isGameImageUrl(v, process.env.NEXT_PUBLIC_SUPABASE_URL) ? v : undefined;
}

const isDuplicate = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

const log = (adminId: string, action: string, gameId: string, notes: string) =>
  prisma.adminActionLog.create({ data: { adminId, action, targetType: "Game", targetId: gameId, notes } });

export async function listMapsForGame(gameId: string) {
  return prisma.tournamentMap.findMany({
    where: { gameId },
    orderBy: { name: "asc" },
    select: { id: true, gameId: true, name: true, imageUrl: true },
  });
}

async function nameTaken(gameId: string, name: string, exceptId?: string) {
  const clash = await prisma.tournamentMap.findFirst({
    where: { gameId, name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  return !!clash;
}

export type MapResult =
  | { error: MapError }
  | { error?: undefined; map: { id: string; gameId: string; name: string; imageUrl: string | null } };

export async function adminCreateMap(
  adminId: string,
  gameId: string,
  input: { name?: unknown; imageUrl?: unknown }
): Promise<MapResult> {
  const name = cleanMapName(input.name);
  const imageUrl = input.imageUrl === undefined ? null : cleanImageUrl(input.imageUrl);
  if (!name || imageUrl === undefined) return { error: "validation_error" };

  const game = await prisma.game.findUnique({ where: { id: gameId }, select: { id: true } });
  if (!game) return { error: "game_not_found" };
  if (await nameTaken(gameId, name)) return { error: "duplicate_name" };
  try {
    const map = await prisma.tournamentMap.create({
      data: { gameId, name, imageUrl },
      select: { id: true, gameId: true, name: true, imageUrl: true },
    });
    await log(adminId, "game_map_created", gameId, name);
    return { map };
  } catch (e) {
    if (isDuplicate(e)) return { error: "duplicate_name" };
    throw e;
  }
}

export async function adminUpdateMap(
  adminId: string,
  gameId: string,
  mapId: string,
  input: { name?: unknown; imageUrl?: unknown }
): Promise<MapResult> {
  const existing = await prisma.tournamentMap.findUnique({ where: { id: mapId } });
  if (!existing || existing.gameId !== gameId) return { error: "not_found" };

  const data: Prisma.TournamentMapUpdateInput = {};
  if (input.name !== undefined) {
    const name = cleanMapName(input.name);
    if (!name) return { error: "validation_error" };
    if (await nameTaken(gameId, name, mapId)) return { error: "duplicate_name" };
    data.name = name;
  }
  if (input.imageUrl !== undefined) {
    const imageUrl = cleanImageUrl(input.imageUrl);
    if (imageUrl === undefined) return { error: "validation_error" };
    data.imageUrl = imageUrl;
  }
  try {
    const map = await prisma.tournamentMap.update({
      where: { id: mapId },
      data,
      select: { id: true, gameId: true, name: true, imageUrl: true },
    });
    await log(adminId, "game_map_updated", gameId, map.name);
    // A replaced picture is deleted from storage (after the save, so a failed save keeps it).
    if (existing.imageUrl && existing.imageUrl !== map.imageUrl) await removeFromStorage([existing.imageUrl]);
    return { map };
  } catch (e) {
    if (isDuplicate(e)) return { error: "duplicate_name" };
    throw e;
  }
}

export async function adminDeleteMap(adminId: string, gameId: string, mapId: string) {
  const existing = await prisma.tournamentMap.findUnique({ where: { id: mapId } });
  if (!existing || existing.gameId !== gameId) return { error: "not_found" as const };
  // Rooms that used it keep their copied name and image; their mapId just becomes null. The picture
  // stays in storage, because those rooms still show it.
  await prisma.tournamentMap.delete({ where: { id: mapId } });
  await log(adminId, "game_map_deleted", gameId, existing.name);
  return { ok: true as const };
}
