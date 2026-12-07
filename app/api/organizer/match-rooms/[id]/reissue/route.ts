// POST /api/organizer/match-rooms/:id/reissue
//   { reason, startAt, revealAt, roomId, roomPassword, expiryMinutes? }
// Starts a room again after the organizer missed the window (or after it was cancelled): new time, new
// details, and the old attempt is kept in its history. The group's players are told why.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { roomError } from "@/lib/match-room-organizer-http";
import { reissueMatchRoom } from "@/lib/services/match-room-recovery";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => null);
  const result = await reissueMatchRoom(auth.organizerProfile.id, auth.organizerProfile.userId ?? null, (await params).id, body);
  if (result.error) return roomError(result.error, result.message);
  return NextResponse.json({ data: result.room });
}
