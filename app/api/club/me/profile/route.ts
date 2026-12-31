// GET /api/club/me/profile — the club owner's enhanced-page settings (+ the trophies they can pin)
// PATCH /api/club/me/profile — save them. Paid club plans only (enhancedProfile).
//   Body (any of): { bannerUrl, bio, socialLinks: {website,youtube,...}, accentColor, pinnedTournamentIds }
import { NextResponse } from "next/server";
import { requireClubOwner } from "@/lib/club-helpers";
import { getClubExtras, updateClubExtras } from "@/lib/services/club-public";

export async function GET() {
  const auth = await requireClubOwner();
  if ("response" in auth) return auth.response;
  const extras = await getClubExtras(auth.club.id);
  if (!extras) return NextResponse.json({ error: { code: "not_found", message: "Club not found." } }, { status: 404 });
  return NextResponse.json(extras, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request) {
  const auth = await requireClubOwner();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => ({}));
  const result = await updateClubExtras(auth.club.id, {
    bannerUrl: body.bannerUrl,
    bio: body.bio,
    socialLinks: body.socialLinks,
    accentColor: body.accentColor,
    pinnedTournamentIds: body.pinnedTournamentIds,
  });
  if (!result.ok) {
    const status = result.error === "plan_required" ? 403 : result.error === "validation" ? 400 : 409;
    return NextResponse.json({ error: { code: result.error, message: result.message } }, { status });
  }
  return NextResponse.json({ ok: true });
}
