// POST /api/organizer/tournaments/:id/postpone  { newStartAt, reason, shiftFollowing? }
// Moves the tournament or session (and its stages, groups, check-in and rooms) later by the same
// amount. With shiftFollowing, the later sessions of its series move too. Everyone who signed up is told.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { postponeError } from "@/lib/postpone-http";
import { postponeTournament } from "@/lib/services/postpone";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => null);
  const result = await postponeTournament(auth.organizerProfile.id, auth.organizerProfile.userId ?? null, (await params).id, body);
  if (result.error) return postponeError(result.error, result.message);
  return NextResponse.json({ moved: result.moved, rooms: result.rooms, clearedDetails: result.clearedDetails, newStartAt: result.newStartAt });
}
