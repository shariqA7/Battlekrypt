// PATCH  /api/organizer/match-rooms/:id  — edit a room (the reveal-time and lock rules apply)
// DELETE /api/organizer/match-rooms/:id  — remove a room nobody has seen the details of
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { roomError } from "@/lib/match-room-organizer-http";
import { deleteMatchRoom, updateMatchRoom } from "@/lib/services/match-room-organizer";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => null);
  const result = await updateMatchRoom(auth.organizerProfile.id, (await params).id, body);
  if (result.error) return roomError(result.error, result.message);
  return NextResponse.json({ data: result.room });
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await deleteMatchRoom(auth.organizerProfile.id, (await params).id);
  if (result.error) return roomError(result.error);
  return NextResponse.json({ data: { deleted: true } });
}
