// POST /api/marketplace/offers — a player offers their game account to one organization.
import { NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth-helpers";
import { createOffer } from "@/lib/services/id-market";
import { ensurePlayer, isFail, marketFail } from "@/lib/id-market-http";

export async function POST(request: Request) {
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  await ensurePlayer(auth.user.id);
  const r = await createOffer(auth.user.id, await request.json().catch(() => ({})));
  if (isFail(r)) return marketFail(r);
  return NextResponse.json(r.data);
}
