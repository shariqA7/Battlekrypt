// PATCH  /api/admin/games/:id/maps/:mapId  - { name?, imageUrl? } (edit access)
// DELETE /api/admin/games/:id/maps/:mapId  - rooms that used it keep their copied name and picture
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-helpers";
import { mapError } from "@/lib/map-http";
import { adminDeleteMap, adminUpdateMap } from "@/lib/services/tournament-maps";

type Ctx = { params: Promise<{ id: string; mapId: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  const auth = await requireAdmin("games");
  if ("response" in auth) return auth.response;
  const { id, mapId } = await params;
  const body = await request.json().catch(() => ({}));
  const result = await adminUpdateMap(auth.admin.id, id, mapId, body ?? {});
  if (result.error) return mapError(result.error);
  return NextResponse.json({ data: result.map });
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const auth = await requireAdmin("games");
  if ("response" in auth) return auth.response;
  const { id, mapId } = await params;
  const result = await adminDeleteMap(auth.admin.id, id, mapId);
  if (result.error) return mapError(result.error);
  return NextResponse.json({ data: { deleted: true } });
}
