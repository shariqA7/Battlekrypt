// GET /api/tournaments/:id/match-rooms — the matches of the caller's group: map, start time, phase and
// the reveal / expiry times for the countdown. Approved registrants only. Never contains an ID or
// password (those come from /api/match-rooms/:id/credentials, and only while the room is live).
import { NextResponse } from "next/server";
import { listMatchRoomsForPlayer } from "@/lib/services/match-room-access";
import { accessError, NO_STORE, requirePlayerForRooms } from "@/lib/match-room-http";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requirePlayerForRooms();
  if ("response" in auth) return auth.response;

  const result = await listMatchRoomsForPlayer(id, auth.playerProfile.id);
  if (result.error) return accessError(result.error, result.message);
  return NextResponse.json(result.data, { headers: NO_STORE });
}
