// POST /api/organizer/tournaments/:id/results/publish — copy the final rank and total points onto each team's
// entry (what prizes, payouts and ratings read).
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { resultsErrorResponse } from "@/lib/results-errors";
import { publishResults } from "@/lib/services/match-results";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await publishResults((await params).id, auth.organizerProfile.id);
  if (result.error) return resultsErrorResponse(result.error, result.message);
  return NextResponse.json({ ok: true, teams: result.teams });
}
