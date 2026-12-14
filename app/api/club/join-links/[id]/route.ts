// DELETE /api/club/join-links/:id — switch a link off (people who already joined stay on the roster).
import { NextResponse } from "next/server";
import { requireApprovedClub } from "@/lib/club-helpers";
import { revokeJoinLink } from "@/lib/services/club-join";
import { joinFail } from "@/lib/club-join-http";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireApprovedClub();
  if ("response" in auth) return auth.response;
  const r = await revokeJoinLink(auth.club.id, id);
  if ("error" in r) return joinFail(r);
  return NextResponse.json(r.data);
}
