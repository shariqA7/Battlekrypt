// POST /api/marketplace/listings/:id/deal — Body: { action, reason? }
//   buyer:  accept (the winning bidder says yes) | confirm (I received the account) | dispute (with a reason)
//   seller: handover (account handed over) | extend (+24h, once) | skip (move on from a bidder who isn't answering)
import { NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth-helpers";
import { acceptOffer, confirmReceived, extendDeal, markHandedOver, openDispute, skipBidder } from "@/lib/services/id-market";
import { isFail, marketFail } from "@/lib/id-market-http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  const b = await request.json().catch(() => ({}));
  const uid = auth.user.id;
  const r =
    b.action === "accept" ? await acceptOffer(uid, id)
    : b.action === "confirm" ? await confirmReceived(uid, id)
    : b.action === "dispute" ? await openDispute(uid, id, b.reason)
    : b.action === "handover" ? await markHandedOver(uid, id)
    : b.action === "extend" ? await extendDeal(uid, id)
    : b.action === "skip" ? await skipBidder(uid, id)
    : null;
  if (!r) return NextResponse.json({ error: { code: "invalid_action", message: "Unknown action." } }, { status: 400 });
  if (isFail(r)) return marketFail(r);
  return NextResponse.json(r.data);
}
