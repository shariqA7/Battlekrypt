// POST /api/marketplace/listings/:id/bid — Body: { amount, contact }
// Must beat the current bid by at least the minimum raise. The response says what you now need to add to lead.
import { NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth-helpers";
import { ensureUserRecord } from "@/lib/ensure-user";
import { placeBid } from "@/lib/services/id-market";
import { ensurePlayer, isFail, marketFail } from "@/lib/id-market-http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  await ensureUserRecord(auth.user);
  await ensurePlayer(auth.user.id);
  const body = await request.json().catch(() => ({}));
  const r = await placeBid(auth.user.id, id, body.amount, body.contact);
  if (isFail(r)) return marketFail(r);
  return NextResponse.json(r.data);
}
