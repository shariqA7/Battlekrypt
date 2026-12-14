// GET /api/club/join-links — the owner's join links
// POST /api/club/join-links — make one. Body: { teamId | gameId (solo), role?, expiresInDays?, maxUses? }
import { NextResponse } from "next/server";
import { requireApprovedClub } from "@/lib/club-helpers";
import { createJoinLink, listJoinLinks } from "@/lib/services/club-join";
import { joinFail } from "@/lib/club-join-http";

export async function GET() {
  const auth = await requireApprovedClub();
  if ("response" in auth) return auth.response;
  return NextResponse.json(await listJoinLinks(auth.club.id), { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const auth = await requireApprovedClub();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => ({}));
  const r = await createJoinLink(auth.club, {
    teamId: typeof body.teamId === "string" ? body.teamId : null,
    gameId: typeof body.gameId === "string" ? body.gameId : null,
    role: typeof body.role === "string" ? body.role : undefined,
    expiresInDays: body.expiresInDays,
    maxUses: body.maxUses,
  });
  if ("error" in r) return joinFail(r);
  return NextResponse.json(r.data, { status: 201 });
}
