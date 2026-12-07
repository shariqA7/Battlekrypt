// GET   /api/organizer/tournaments/:id/qualification  — the stage the groups feed, how many go through, the
//                                                        tie-break order, and each group's state
// PATCH /api/organizer/tournaments/:id/qualification  — { advanceTopPerGroup?: number | null, tieBreakOrder?: string[] }
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { qualError } from "@/lib/qualification-http";
import { getQualificationSettings, saveQualificationSettings } from "@/lib/services/group-qualification";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await getQualificationSettings(auth.organizerProfile.id, (await params).id);
  if (result.error) return qualError(result.error, result.message);
  return NextResponse.json(result.data, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => ({}));
  const result = await saveQualificationSettings(auth.organizerProfile.id, (await params).id, body && typeof body === "object" ? body : {});
  if (result.error) return qualError(result.error, result.message);
  return NextResponse.json({ ok: true });
}
