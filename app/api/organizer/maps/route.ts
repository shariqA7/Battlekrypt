// GET /api/organizer/maps?gameId=...  — the official maps of a game, for the room form's drop-down.
// Read-only: the admins keep the list. A map that isn't listed is typed into the room as plain text.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { listMapsForGame } from "@/lib/services/tournament-maps";

export async function GET(request: Request) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const gameId = new URL(request.url).searchParams.get("gameId");
  if (!gameId) {
    return NextResponse.json({ error: { code: "validation_error", message: "gameId is required." } }, { status: 400 });
  }
  return NextResponse.json({ data: await listMapsForGame(gameId) });
}
