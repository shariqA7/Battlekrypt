// GET /api/club-join/:code — what the link is for (public: club name, game, team; never the roster).
// POST /api/club-join/:code — the signed-in player joins. Body: { confirmLeave?: boolean }
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import { requireSignedIn } from "@/lib/auth-helpers";
import { ensureUserRecord } from "@/lib/ensure-user";
import { getJoinPreview, joinViaLink } from "@/lib/services/club-join";
import { joinFail } from "@/lib/club-join-http";

export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const player = user ? await prisma.playerProfile.findUnique({ where: { userId: user.id }, select: { id: true } }) : null;
  const preview = await getJoinPreview(code, player?.id);
  if (!preview) return NextResponse.json({ error: { code: "not_found", message: "This link isn't valid." } }, { status: 404 });
  return NextResponse.json(preview, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  await ensureUserRecord(auth.user);
  const player =
    (await prisma.playerProfile.findUnique({ where: { userId: auth.user.id } })) ??
    (await prisma.playerProfile.create({ data: { userId: auth.user.id } }));
  const body = await request.json().catch(() => ({}));
  const r = await joinViaLink(code, player.id, body.confirmLeave === true);
  if ("error" in r) return joinFail(r);
  return NextResponse.json(r.data);
}
