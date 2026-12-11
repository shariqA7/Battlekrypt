// POST /api/stages/:id/slots/purchase — a player buys a slot in this stage.
// Body: { paymentProofUrl, paymentReference, customFieldResponses?, clubTeamId? (team games), memberPlayerIds? (direct team entry) }
// The server decides whether it is a direct entry or a comeback from the buyer's own situation.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSignedIn } from "@/lib/auth-helpers";
import { ensureUserRecord } from "@/lib/ensure-user";
import { purchaseStageSlot } from "@/lib/services/stage-slots";
import { slotFail } from "@/lib/stage-slot-http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  await ensureUserRecord(auth.user);

  const player =
    (await prisma.playerProfile.findUnique({ where: { userId: auth.user.id } })) ??
    (await prisma.playerProfile.create({ data: { userId: auth.user.id } }));

  const body = await request.json().catch(() => ({}));
  const result = await purchaseStageSlot({
    stageId: id,
    playerId: player.id,
    payerUserId: auth.user.id,
    paymentProofUrl: typeof body.paymentProofUrl === "string" ? body.paymentProofUrl : undefined,
    paymentReference: typeof body.paymentReference === "string" ? body.paymentReference : undefined,
    customFieldResponses: body.customFieldResponses,
    clubTeamId: typeof body.clubTeamId === "string" ? body.clubTeamId : undefined,
    memberPlayerIds: Array.isArray(body.memberPlayerIds) ? body.memberPlayerIds.filter((x: unknown) => typeof x === "string") : undefined,
  });
  if ("error" in result) return slotFail(result);
  return NextResponse.json(result.data, { status: 201 });
}
