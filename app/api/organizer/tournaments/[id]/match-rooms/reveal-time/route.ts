// POST /api/organizer/tournaments/:id/match-rooms/reveal-time
//   { minutesBeforeStart: 15 }  or  { revealAt: "<ISO time>" }   (+ optional groupId)
// Sets the reveal time of every room that may still move; the rest are listed in `skipped`.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { roomError } from "@/lib/match-room-organizer-http";
import { bulkSetRevealTime } from "@/lib/services/match-room-organizer";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => null);
  const result = await bulkSetRevealTime(auth.organizerProfile.id, (await params).id, body);
  if (result.error) return roomError(result.error, result.message);
  return NextResponse.json({ updated: result.updated, skipped: result.skipped });
}
