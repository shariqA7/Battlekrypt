// PUT    /api/organizer/match-rooms/:id/results  { rows: [{ registrationId, placement, kills }] }
//        Saves every team's result for this match (replaces what was there). A team left out didn't play.
//        Saving finishes the match and deletes its room details.
// DELETE /api/organizer/match-rooms/:id/results  clears this match's results.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { resultsErrorResponse } from "@/lib/results-errors";
import { saveMatchResults } from "@/lib/services/match-results";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => ({}));
  const result = await saveMatchResults((await params).id, auth.organizerProfile.id, body.rows);
  if (result.error) return resultsErrorResponse(result.error, result.message);
  return NextResponse.json({ ok: true, saved: result.saved });
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await saveMatchResults((await params).id, auth.organizerProfile.id, []);
  if (result.error) return resultsErrorResponse(result.error, result.message);
  return NextResponse.json({ ok: true });
}
