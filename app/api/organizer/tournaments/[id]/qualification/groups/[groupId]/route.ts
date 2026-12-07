// PATCH /api/organizer/tournaments/:id/qualification/groups/:groupId  { finalized: boolean }
// Closes (or reopens) a group's results. Players see "qualification pending" until it is closed.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { qualError } from "@/lib/qualification-http";
import { setGroupFinalized } from "@/lib/services/group-qualification";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; groupId: string }> }) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const { id, groupId } = await params;
  const body = (await request.json().catch(() => ({}))) as { finalized?: unknown };
  if (typeof body.finalized !== "boolean") return qualError("validation_error", "Send finalized as true or false.");
  const result = await setGroupFinalized(auth.organizerProfile.id, id, groupId, body.finalized);
  if (result.error) return qualError(result.error, result.message);
  return NextResponse.json({ ok: true });
}
