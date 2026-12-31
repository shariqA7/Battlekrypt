// GET/PATCH /api/admin/marketplace-settings — switch the Game ID marketplace on, listing review on/off, and the fee.
//   PATCH body (any of): { enabled, needsReview, feePercent, feeMin }
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-helpers";
import { getMarketSettings, updateMarketSettings } from "@/lib/services/id-market";
import { isFail, marketFail } from "@/lib/id-market-http";

export async function GET() {
  const auth = await requireAdmin("settings", "view");
  if ("response" in auth) return auth.response;
  return NextResponse.json(await getMarketSettings());
}

export async function PATCH(request: Request) {
  const auth = await requireAdmin("settings");
  if ("response" in auth) return auth.response;
  const b = await request.json().catch(() => ({}));
  const r = await updateMarketSettings({ enabled: b.enabled, needsReview: b.needsReview, feePercent: b.feePercent, feeMin: b.feeMin });
  if (isFail(r)) return marketFail(r);
  return NextResponse.json(r.data);
}
