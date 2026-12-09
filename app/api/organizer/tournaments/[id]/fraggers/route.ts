// PATCH /api/organizer/tournaments/:id/fraggers  { visibility: "hidden" | "after_group" | "after_event" }
// When the top-fraggers list goes public.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { fraggersErrorResponse } from "@/lib/fraggers-http";
import { setFraggersVisibility } from "@/lib/services/fraggers";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = (await request.json().catch(() => ({}))) as { visibility?: unknown };
  const result = await setFraggersVisibility(auth.organizerProfile.id, (await params).id, body.visibility);
  if (result.error) return fraggersErrorResponse(result.error, result.message);
  return NextResponse.json({ ok: true });
}
