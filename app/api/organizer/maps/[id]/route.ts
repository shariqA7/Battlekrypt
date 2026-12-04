// PATCH  /api/organizer/maps/:id — { name?, imageUrl? }
// DELETE /api/organizer/maps/:id — rooms that used it keep the copied name and image
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { deleteMap, updateMap } from "@/lib/services/tournament-maps";
import { mapError } from "@/lib/map-http";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => ({}));
  const result = await updateMap(auth.organizerProfile.id, id, body);
  if (result.error) return mapError(result.error);
  return NextResponse.json({ data: result.map });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await deleteMap(auth.organizerProfile.id, id);
  if (result.error) return mapError(result.error);
  return NextResponse.json({ data: { deleted: true } });
}
