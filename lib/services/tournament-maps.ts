// The organizer's map library (per game). A map is just a name and an image; the room form's drop-down
// reads this list, and picking one COPIES its name and image onto the MatchRoom, so editing or deleting
// a map never changes a session that already used it.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type MapError = "validation_error" | "game_not_found" | "duplicate_name" | "not_found";

export const MAP_NAME_MAX = 60;

function cleanName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  return t.length >= 1 && t.length <= MAP_NAME_MAX ? t : null;
}

// Empty string / null clears the image; anything else must be an http(s) URL.
function cleanImageUrl(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "string" || v.length > 500) return undefined;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? v : undefined;
  } catch {
    return undefined;
  }
}

const isDuplicate = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

export async function listMaps(organizerId: string, gameId?: string | null) {
  return prisma.tournamentMap.findMany({
    where: { organizerId, ...(gameId ? { gameId } : {}) },
    orderBy: [{ gameId: "asc" }, { name: "asc" }],
  });
}

export async function createMap(
  organizerId: string,
  input: { gameId?: unknown; name?: unknown; imageUrl?: unknown }
) {
  const name = cleanName(input.name);
  const imageUrl = cleanImageUrl(input.imageUrl);
  if (!name || typeof input.gameId !== "string" || (input.imageUrl !== undefined && imageUrl === undefined)) {
    return { error: "validation_error" as const };
  }
  const game = await prisma.game.findUnique({ where: { id: input.gameId }, select: { id: true } });
  if (!game) return { error: "game_not_found" as const };
  try {
    const map = await prisma.tournamentMap.create({
      data: { organizerId, gameId: game.id, name, imageUrl: imageUrl ?? null },
    });
    return { map };
  } catch (e) {
    if (isDuplicate(e)) return { error: "duplicate_name" as const };
    throw e;
  }
}

export async function updateMap(
  organizerId: string,
  id: string,
  input: { name?: unknown; imageUrl?: unknown }
) {
  const existing = await prisma.tournamentMap.findUnique({ where: { id } });
  if (!existing || existing.organizerId !== organizerId) return { error: "not_found" as const };

  const data: Prisma.TournamentMapUpdateInput = {};
  if (input.name !== undefined) {
    const name = cleanName(input.name);
    if (!name) return { error: "validation_error" as const };
    data.name = name;
  }
  if (input.imageUrl !== undefined) {
    const imageUrl = cleanImageUrl(input.imageUrl);
    if (imageUrl === undefined) return { error: "validation_error" as const };
    data.imageUrl = imageUrl;
  }
  try {
    const map = await prisma.tournamentMap.update({ where: { id }, data });
    return { map };
  } catch (e) {
    if (isDuplicate(e)) return { error: "duplicate_name" as const };
    throw e;
  }
}

export async function deleteMap(organizerId: string, id: string) {
  const existing = await prisma.tournamentMap.findUnique({ where: { id } });
  if (!existing || existing.organizerId !== organizerId) return { error: "not_found" as const };
  // Rooms keep their copied name and image; their mapId just becomes null.
  await prisma.tournamentMap.delete({ where: { id } });
  return { ok: true as const };
}
