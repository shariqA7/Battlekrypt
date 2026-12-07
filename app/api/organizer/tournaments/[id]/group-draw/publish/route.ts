// POST   /api/organizer/tournaments/:id/group-draw/publish  — announce the groups (players see them, everyone is told)
// DELETE /api/organizer/tournaments/:id/group-draw/publish  — hide them again (before the tournament starts)
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { drawError } from "@/lib/group-draw-http";
import { publishGroups, unpublishGroups } from "@/lib/services/group-draw";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await publishGroups(auth.organizerProfile.id, (await params).id);
  if (result.error) return drawError(result.error, result.message);
  return NextResponse.json({ ok: true, notified: result.notified });
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await unpublishGroups(auth.organizerProfile.id, (await params).id);
  if (result.error) return drawError(result.error, result.message);
  return NextResponse.json({ ok: true });
}
