// POST /api/stage-slot-purchases/:id/reject — organizer declines; the buyer is owed their money back.
// Body: { reason? }
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { rejectStageSlotPurchase } from "@/lib/services/stage-slots";
import { slotFail } from "@/lib/stage-slot-http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => ({}));
  const result = await rejectStageSlotPurchase(id, auth.organizerProfile.id, typeof body.reason === "string" ? body.reason : undefined);
  if ("error" in result) return slotFail(result);
  return NextResponse.json(result.data);
}
