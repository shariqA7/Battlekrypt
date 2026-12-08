// PATCH /api/organizer/tournaments/:id/qualification/groups/:groupId  { finalized: boolean, resolveTie?: string[] }
// Closes (or reopens) a group's results. With "teams that go through" set, closing advances the group's top N
// from its standings; teams level across the cut are returned (409 tie_at_cut) until the organizer picks
// them with resolveTie. Players see "qualification pending" until it is closed.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { qualError } from "@/lib/qualification-http";
import { setGroupFinalized } from "@/lib/services/group-qualification";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; groupId: string }> }) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const { id, groupId } = await params;
  const body = (await request.json().catch(() => ({}))) as { finalized?: unknown; resolveTie?: unknown };
  if (typeof body.finalized !== "boolean") return qualError("validation_error", "Send finalized as true or false.");
  const resolveTie = Array.isArray(body.resolveTie) && body.resolveTie.every((x) => typeof x === "string") ? (body.resolveTie as string[]) : undefined;
  const result = await setGroupFinalized(auth.organizerProfile.id, id, groupId, body.finalized, { resolveTie });
  if (result.error) return qualError(result.error, result.message, result.tie ? { tie: result.tie } : {});
  return NextResponse.json({ ok: true, mode: result.mode, advanced: result.advanced });
}
