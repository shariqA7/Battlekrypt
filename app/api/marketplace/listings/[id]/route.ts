// GET /api/marketplace/listings/:id — one listing, as THIS viewer may see it (names and contacts stay private)
// DELETE /api/marketplace/listings/:id — the seller cancels (not once an auction has bids)
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireSignedIn } from "@/lib/auth-helpers";
import { cancelListing, getListingView } from "@/lib/services/id-market";
import { isFail, marketFail } from "@/lib/id-market-http";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const view = await getListingView(id, user?.id ?? null);
  if (!view) return NextResponse.json({ error: { code: "not_found", message: "Listing not found." } }, { status: 404 });
  return NextResponse.json(view, { headers: { "Cache-Control": "private, no-store" } });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  const r = await cancelListing(auth.user.id, id);
  if (isFail(r)) return marketFail(r);
  return NextResponse.json(r.data);
}
