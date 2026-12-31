// POST /api/marketplace/listings/:id/buy — fixed price: hold the account for me. Body: { contact }
// Only one buyer can ever get it. The response includes the seller's contact.
import { NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth-helpers";
import { ensureUserRecord } from "@/lib/ensure-user";
import { buyFixed } from "@/lib/services/id-market";
import { ensurePlayer, isFail, marketFail } from "@/lib/id-market-http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  await ensureUserRecord(auth.user);
  await ensurePlayer(auth.user.id);
  const body = await request.json().catch(() => ({}));
  const r = await buyFixed(auth.user.id, id, body.contact);
  if (isFail(r)) return marketFail(r);
  return NextResponse.json(r.data);
}
