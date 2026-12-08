// GET /api/tournaments/:id/results — anyone: the results tables (one per group, plus all groups together).
// Nothing is returned for an event whose groups haven't been announced yet.
import { NextResponse } from "next/server";
import { getResultsView } from "@/lib/services/match-results";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return NextResponse.json(await getResultsView(id, { forPublic: true }));
}
