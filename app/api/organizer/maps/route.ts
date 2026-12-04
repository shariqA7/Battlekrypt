// GET  /api/organizer/maps?gameId=...  — the organizer's map library (optionally for one game)
// POST /api/organizer/maps             — { gameId, name, imageUrl? } add a map
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { createMap, listMaps } from "@/lib/services/tournament-maps";
import { mapError } from "@/lib/map-http";

export async function GET(request: Request) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const gameId = new URL(request.url).searchParams.get("gameId");
  return NextResponse.json({ data: await listMaps(auth.organizerProfile.id, gameId) });
}

export async function POST(request: Request) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => ({}));
  const result = await createMap(auth.organizerProfile.id, body);
  if (result.error) return mapError(result.error);
  return NextResponse.json({ data: result.map }, { status: 201 });
}
