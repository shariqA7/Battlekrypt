// GET /api/donations/pledges — my monthly gifts (active or paused).
import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/player-helpers";
import { listMyPledges } from "@/lib/services/donation-pledges";

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if ("response" in auth) return auth.response;
  return NextResponse.json(await listMyPledges(auth.user.id), { headers: { "Cache-Control": "private, no-store" } });
}
