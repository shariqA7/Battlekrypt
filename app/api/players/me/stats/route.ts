// GET /api/players/me/stats — the signed-in player's own stats.
// Everyone gets the basics; `more` (extended numbers, match history, rating history) only on a plan with extendedStats.
import { NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth-helpers";
import { getMyStats } from "@/lib/services/player-stats";

export async function GET() {
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  const stats = await getMyStats(auth.user.id);
  if (!stats) return NextResponse.json({ error: { code: "not_found", message: "No player profile." } }, { status: 404 });
  return NextResponse.json(stats, { headers: { "Cache-Control": "private, no-store" } });
}
