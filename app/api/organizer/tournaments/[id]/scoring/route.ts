// PUT    /api/organizer/tournaments/:id/scoring — this tournament's own points table.
//        Body: { placement: number[] (1st, 2nd, ...), killPoints: number }
// DELETE /api/organizer/tournaments/:id/scoring — go back to the game's official table.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { resultsErrorResponse } from "@/lib/results-errors";
import { effectiveScoring, setTournamentScoring } from "@/lib/services/match-results";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Ctx) {
  const { id } = await params;
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => null);
  const result = await setTournamentScoring(id, auth.organizerProfile.id, body);
  if (result.error) return resultsErrorResponse(result.error, result.message);
  return NextResponse.json(await effectiveScoring(id));
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await setTournamentScoring(id, auth.organizerProfile.id, null);
  if (result.error) return resultsErrorResponse(result.error, result.message);
  return NextResponse.json(await effectiveScoring(id));
}
