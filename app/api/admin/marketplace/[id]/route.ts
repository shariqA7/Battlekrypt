// POST /api/admin/marketplace/:id — Body: { action: "approve" | "reject" | "dispute_for_seller" | "dispute_for_buyer", note? }
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-helpers";
import { resolveDispute, reviewListing } from "@/lib/services/id-market";
import { isFail, marketFail } from "@/lib/id-market-http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireAdmin("approvals");
  if ("response" in auth) return auth.response;
  const b = await request.json().catch(() => ({}));
  const note = typeof b.note === "string" ? b.note : undefined;
  const r =
    b.action === "approve" ? await reviewListing(auth.admin.id, id, true, note)
    : b.action === "reject" ? await reviewListing(auth.admin.id, id, false, note)
    : b.action === "dispute_for_seller" ? await resolveDispute(auth.admin.id, id, "for_seller", note)
    : b.action === "dispute_for_buyer" ? await resolveDispute(auth.admin.id, id, "for_buyer", note)
    : null;
  if (!r) return NextResponse.json({ error: { code: "invalid_action", message: "Unknown action." } }, { status: 400 });
  if (isFail(r)) return marketFail(r);
  return NextResponse.json(r.data);
}
