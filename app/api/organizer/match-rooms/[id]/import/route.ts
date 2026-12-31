// POST /api/organizer/match-rooms/:id/import
//      Starts (or reopens) the screenshot import for this match: { importId }. One draft per match.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { importErrorResponse } from "@/lib/import-errors";
import { startImport } from "@/lib/services/result-import";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await startImport((await params).id, auth.organizerProfile.id, auth.organizerProfile.userId);
  if (result.error) return importErrorResponse(result);
  return NextResponse.json({ importId: result.importId });
}
