// PATCH /api/donations/pledges/:id — body: { action: "pause" | "resume" | "cancel" | "amount", amount? }
// Changing the amount applies from the next monthly gift; a payment already sent keeps its own amount.
import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/player-helpers";
import { banGuard } from "@/lib/services/bans";
import { updatePledge } from "@/lib/services/donation-pledges";
import { isPledgeAction } from "@/lib/donation-pledges";
import { donationError } from "@/lib/donation-http";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireAuthenticatedUser();
  if ("response" in auth) return auth.response;
  const banned = await banGuard(auth.user.id);
  if (banned) return banned;
  const b = await request.json().catch(() => ({}));
  if (!isPledgeAction(b.action)) return NextResponse.json({ error: { code: "invalid_action", message: "Choose pause, resume, cancel or amount." } }, { status: 400 });
  const r = await updatePledge(auth.user.id, id, b.action, b.amount);
  if ("error" in r) return donationError(r);
  return NextResponse.json(r.data);
}
