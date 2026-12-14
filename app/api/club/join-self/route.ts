// POST /api/club/join-self — the club owner also plays: put their own player profile on a team of the club.
// Body: { teamId | gameId (solo), role? }
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApprovedClub } from "@/lib/club-helpers";
import { joinOwnClub } from "@/lib/services/club-join";
import { joinFail } from "@/lib/club-join-http";

export async function POST(request: Request) {
  const auth = await requireApprovedClub();
  if ("response" in auth) return auth.response;
  const player =
    (await prisma.playerProfile.findUnique({ where: { userId: auth.user.id } })) ??
    (await prisma.playerProfile.create({ data: { userId: auth.user.id } }));
  const body = await request.json().catch(() => ({}));
  const r = await joinOwnClub(auth.club, player.id, {
    teamId: typeof body.teamId === "string" ? body.teamId : null,
    gameId: typeof body.gameId === "string" ? body.gameId : null,
    role: typeof body.role === "string" ? body.role : undefined,
  });
  if ("error" in r) return joinFail(r);
  return NextResponse.json(r.data);
}
