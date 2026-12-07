// POST /api/organizer/match-rooms/:id/cancel  { reason }
// The room won't be played. Players are told why. It can be reissued later.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { roomError } from "@/lib/match-room-organizer-http";
import { cancelMatchRoom } from "@/lib/services/match-room-recovery";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => null);
  const result = await cancelMatchRoom(auth.organizerProfile.id, (await params).id, body);
  if (result.error) return roomError(result.error, result.message);
  return NextResponse.json({ data: result.room });
}
