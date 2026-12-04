// GET  /api/admin/games/:id/maps  - the game's official maps (view access)
// POST /api/admin/games/:id/maps  - add one: { name, imageUrl? } (edit access)
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-helpers";
import { mapError } from "@/lib/map-http";
import { adminCreateMap, listMapsForGame } from "@/lib/services/tournament-maps";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  const auth = await requireAdmin("games", "view");
  if ("response" in auth) return auth.response;
  return NextResponse.json({ data: await listMapsForGame((await params).id) });
}

export async function POST(request: Request, { params }: Ctx) {
  const auth = await requireAdmin("games");
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => ({}));
  const result = await adminCreateMap(auth.admin.id, (await params).id, body ?? {});
  if (result.error) return mapError(result.error);
  return NextResponse.json({ data: result.map }, { status: 201 });
}
