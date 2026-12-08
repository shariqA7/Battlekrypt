// POST /api/organizer/match-rooms/:id/end — the match is over: the room is marked finished and its stored ID
// and password are deleted. (Saving the match's results does the same.)
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { roomError } from "@/lib/match-room-organizer-http";
import { endMatchRoom } from "@/lib/services/match-room-recovery";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await endMatchRoom(auth.organizerProfile.id, (await params).id);
  if (result.error) return roomError(result.error, result.message);
  return NextResponse.json({ data: result.room });
}
