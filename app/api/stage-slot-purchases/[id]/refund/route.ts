// PATCH /api/stage-slot-purchases/:id/refund — the organizer acts on the refund of a rejected stage slot.
// Body: { action: "owe" | "decline" | "refunded" }   (same actions as /api/registrations/:id/refund)
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { actOnSlotRefund } from "@/lib/services/stage-slots";
import { slotFail } from "@/lib/stage-slot-http";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => ({}));
  if (!["owe", "decline", "refunded"].includes(body.action)) {
    return NextResponse.json({ error: { code: "invalid_action", message: "Choose owe, decline or refunded." } }, { status: 400 });
  }
  const result = await actOnSlotRefund(id, auth.organizerProfile.id, body.action);
  if ("error" in result) return slotFail(result);
  return NextResponse.json(result.data);
}
