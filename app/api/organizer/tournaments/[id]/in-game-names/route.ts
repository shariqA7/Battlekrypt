// PUT /api/organizer/tournaments/:id/in-game-names
//   { entries: [{ registrationId, playerId, inGameName }] }   (empty name clears it)
// The handle each player uses in the game. Two players can't share a name.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { fraggersErrorResponse } from "@/lib/fraggers-http";
import { saveInGameNames } from "@/lib/services/fraggers";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = (await request.json().catch(() => ({}))) as { entries?: unknown };
  const result = await saveInGameNames(auth.organizerProfile.id, (await params).id, body.entries as never);
  if (result.error) return fraggersErrorResponse(result.error, result.message);
  return NextResponse.json({ ok: true, saved: result.saved });
}
