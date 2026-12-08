// GET  /api/organizer/tournaments/:id/match-rooms  — the event's rooms WITH their ID and password (the
//                                                    organizer's own view), plus its maps and groups
// POST /api/organizer/tournaments/:id/match-rooms  — add a room
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { roomError } from "@/lib/match-room-organizer-http";
import { createMatchRoom, listRoomsForOrganizer } from "@/lib/services/match-room-organizer";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await listRoomsForOrganizer(auth.organizerProfile.id, (await params).id);
  if (result.error) return roomError(result.error, result.message);
  return NextResponse.json(result.data, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => null);
  const result = await createMatchRoom(auth.organizerProfile.id, (await params).id, body);
  if (result.error) return roomError(result.error, result.message);
  return NextResponse.json({ data: result.room }, { status: 201 });
}
