// GET /api/organizer/analytics/export?kind=events|registrations|revenue&range=30d|90d|365d|all&game=<id>&type=<kind>
// A CSV download of the organizer's own analytics. A paid-plan feature. Names and money only (no emails or phones).
import { requireOrganizer } from "@/lib/auth-helpers";
import { resolvePlan } from "@/lib/plans";
import { rateLimit } from "@/lib/rate-limit";
import { hasAdvancedAnalytics, parseRange } from "@/lib/analytics-rules";
import { exportOrganizerCsv, type ExportKind } from "@/lib/services/organizer-analytics";

const json = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status });

export async function GET(request: Request) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const org = auth.organizerProfile;
  const plan = await resolvePlan("organizer", org);
  if (!hasAdvancedAnalytics(plan.limits)) return json(403, "upgrade_required", "Exporting analytics is part of the advanced analytics on a paid plan.");
  const rl = await rateLimit(`analytics-export:${org.id}`, 20, 60 * 60 * 1000);
  if (!rl.allowed) return json(429, "rate_limited", "Too many exports. Please try again later.");

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind");
  if (kind !== "events" && kind !== "registrations" && kind !== "revenue") return json(400, "validation_error", "Choose events, registrations or revenue.");
  const range = parseRange(url.searchParams.get("range"));
  const csv = await exportOrganizerCsv(org.id, kind as ExportKind, { range, gameId: url.searchParams.get("game"), type: url.searchParams.get("type") });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="battlekrypt-${kind}-${range}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
