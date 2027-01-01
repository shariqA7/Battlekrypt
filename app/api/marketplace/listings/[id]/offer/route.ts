// POST /api/marketplace/listings/:id/offer — Body: { action: "accept" | "counter" | "reject", amount?, contact? }
import { NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth-helpers";
import { answerOffer } from "@/lib/services/id-market";
import { isFail, marketFail } from "@/lib/id-market-http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  const r = await answerOffer(auth.user.id, (await params).id, await request.json().catch(() => ({})));
  if (isFail(r)) return marketFail(r);
  return NextResponse.json(r.data);
}
