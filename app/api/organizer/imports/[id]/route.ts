// GET    /api/organizer/imports/:id   The review table: matched teams and players, problems, what is left unmatched,
//                                     and the organizer's scan balance.
// PATCH  /api/organizer/imports/:id   { rows?, teams?, players? }  The organizer's corrections (see
//                                     applyOverridesPatch in lib/result-import-match.ts). Returns the new table.
// DELETE /api/organizer/imports/:id   Throws the import away. Scans already used for it stay used.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { importErrorResponse } from "@/lib/import-errors";
import { discardImport, editImport, getImportView } from "@/lib/services/result-import";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const view = await getImportView((await params).id, auth.organizerProfile.id);
  if (view.error) return importErrorResponse(view);
  return NextResponse.json(view);
}

export async function PATCH(request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => null);
  const view = await editImport((await params).id, auth.organizerProfile.id, body);
  if (view.error) return importErrorResponse(view);
  return NextResponse.json(view);
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await discardImport((await params).id, auth.organizerProfile.id);
  if (result.error) return importErrorResponse(result);
  return NextResponse.json({ ok: true });
}
