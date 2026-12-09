// POST /api/stage-slot-purchases/:id/approve — organizer confirms the payment; the team enters the stage.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { approveStageSlotPurchase } from "@/lib/services/stage-slots";
import { slotFail } from "@/lib/stage-slot-http";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await approveStageSlotPurchase(id, auth.organizerProfile.id);
  if ("error" in result) return slotFail(result);
  return NextResponse.json(result.data);
}
