// GET /api/tournaments/:id/stage-slots — organizer: every slot purchase for this tournament (with the buyer).
// Organizer-only on purpose: how a team got into a stage is never public.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { listStageSlotPurchases } from "@/lib/services/stage-slots";
import { slotFail } from "@/lib/stage-slot-http";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await listStageSlotPurchases(id, auth.organizerProfile.id);
  if ("error" in result) return slotFail(result);
  return NextResponse.json(result.data);
}
