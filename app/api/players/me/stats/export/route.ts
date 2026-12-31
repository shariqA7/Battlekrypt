// GET /api/players/me/stats/export?type=matches|tournaments|summary — CSV download of the player's own stats.
// Paid player plans only (extendedStats). Spreadsheet formulas in names are defused (see lib/player-stats.ts).
import { NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth-helpers";
import { exportMyStats } from "@/lib/services/player-stats";
import { EXPORT_KINDS, type ExportKind } from "@/lib/player-stats";

export async function GET(request: Request) {
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  const type = new URL(request.url).searchParams.get("type") ?? "summary";
  if (!EXPORT_KINDS.includes(type as ExportKind)) {
    return NextResponse.json({ error: { code: "invalid_type", message: "Choose matches, tournaments or summary." } }, { status: 400 });
  }
  const result = await exportMyStats(auth.user.id, type as ExportKind);
  if ("error" in result) {
    const status = result.error === "extended_stats_required" ? 403 : 404;
    return NextResponse.json({ error: { code: result.error, message: result.message } }, { status });
  }
  return new NextResponse(result.data.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${result.data.filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
