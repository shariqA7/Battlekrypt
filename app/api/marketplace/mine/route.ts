// GET /api/marketplace/mine — my listings (as a seller) and my bids (as a buyer)
import { NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth-helpers";
import { listMyBids, listMyListings } from "@/lib/services/id-market";

export async function GET() {
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  const [listings, bids] = await Promise.all([listMyListings(auth.user.id), listMyBids(auth.user.id)]);
  return NextResponse.json({ listings, bids }, { headers: { "Cache-Control": "private, no-store" } });
}
