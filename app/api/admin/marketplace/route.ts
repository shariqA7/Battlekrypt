// GET /api/admin/marketplace — listings waiting for review, and disputes waiting for a decision (Approvals permission).
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-helpers";
import { listForAdmin } from "@/lib/services/id-market";

export async function GET() {
  const auth = await requireAdmin("approvals", "view");
  if ("response" in auth) return auth.response;
  return NextResponse.json(await listForAdmin(), { headers: { "Cache-Control": "private, no-store" } });
}
