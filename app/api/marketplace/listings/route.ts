// GET /api/marketplace/listings?gameId=&saleType=fixed|auction — what is for sale right now (public)
// POST /api/marketplace/listings — a verified organizer lists an account. Body: { gameId, title, description, saleType,
//   currency, fixedPrice | (startPrice, minIncrement, durationHours), sellerContact, media: [{ kind, url }] }
import { NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth-helpers";
import { createListing, listActiveListings } from "@/lib/services/id-market";
import { isFail, marketFail } from "@/lib/id-market-http";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const saleType = q.get("saleType");
  const rows = await listActiveListings({ gameId: q.get("gameId") ?? undefined, saleType: saleType === "fixed" || saleType === "auction" ? saleType : undefined });
  return NextResponse.json(rows, { headers: { "Cache-Control": "public, max-age=10" } });
}

export async function POST(request: Request) {
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => ({}));
  const r = await createListing(auth.user.id, body);
  if (isFail(r)) return marketFail(r);
  return NextResponse.json(r.data, { status: 201 });
}
