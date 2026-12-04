// GET /api/match-rooms/:id/credentials — the room's ID and password, ONLY while it is live (after its
// reveal time, before it expires) and only for an approved member of the room's group. Before the
// reveal time, after the expiry, or for any other room it answers without the credentials.
import { NextResponse } from "next/server";
import { getMatchRoomCredentials } from "@/lib/services/match-room-access";
import { accessError, jsonError, NO_STORE, requirePlayerForRooms } from "@/lib/match-room-http";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requirePlayerForRooms();
  if ("response" in auth) return auth.response;

  const result = await getMatchRoomCredentials(id, auth.playerProfile.id);
  if (!result.error) return NextResponse.json(result.data, { headers: NO_STORE });

  if (result.error === "not_live") {
    const messages = {
      countdown: "Room details aren't revealed yet.",
      awaiting: "The organizer is still adding the room details.",
      expired: "These room details have expired.",
      forfeited: "This room was cancelled.",
      completed: "This match is finished.",
      not_scheduled: "No reveal time has been set yet.",
      live: "",
    } as const;
    return jsonError("not_live", messages[result.phase], 403, {
      phase: result.phase,
      revealAt: result.revealAt,
      expiresAt: result.expiresAt,
      now: result.now,
    });
  }
  return accessError(result.error, result.message);
}
