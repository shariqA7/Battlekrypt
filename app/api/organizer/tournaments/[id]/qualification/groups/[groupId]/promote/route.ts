// POST /api/organizer/tournaments/:id/qualification/groups/:groupId/promote  { registrationId? }
// Advances the next team in the group's standings (after a qualified team was disqualified). Teams level for
// that place are returned (409 tie_at_cut with candidates) until the organizer picks one.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { qualError } from "@/lib/qualification-http";
import { promoteNextTeam } from "@/lib/services/group-qualification";

export async function POST(request: Request, { params }: { params: Promise<{ id: string; groupId: string }> }) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const { id, groupId } = await params;
  const body = (await request.json().catch(() => ({}))) as { registrationId?: unknown };
  const registrationId = typeof body.registrationId === "string" ? body.registrationId : undefined;
  const result = await promoteNextTeam(auth.organizerProfile.id, id, groupId, { registrationId });
  if (result.error) return qualError(result.error, result.message, result.candidates ? { candidates: result.candidates } : {});
  return NextResponse.json({ ok: true, promoted: result.promoted });
}
