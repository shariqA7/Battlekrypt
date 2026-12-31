// POST /api/organizer/imports/:id/apply
//      Writes the reviewed table as this match's results (replacing any results already saved for it), the same
//      way typing them in does. Refused with the list of "problems" while anything still needs fixing.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { importErrorResponse } from "@/lib/import-errors";
import { applyImport } from "@/lib/services/result-import";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await applyImport((await params).id, auth.organizerProfile.id);
  if (result.error) return importErrorResponse(result);
  return NextResponse.json({ ok: true, saved: result.saved });
}
