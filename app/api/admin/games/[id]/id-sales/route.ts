// PATCH /api/admin/games/:id/id-sales — { allowed: boolean }. Allow or stop Game ID sales for one game
// (publishers' rules on account trading differ game by game).
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-helpers";
import { setGameIdSales } from "@/lib/services/id-market";
import { isFail, marketFail } from "@/lib/id-market-http";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireAdmin("games");
  if ("response" in auth) return auth.response;
  const b = await request.json().catch(() => ({}));
  if (typeof b.allowed !== "boolean") return NextResponse.json({ error: { code: "validation_error", message: "Send allowed: true or false." } }, { status: 400 });
  const r = await setGameIdSales(id, b.allowed);
  if (isFail(r)) return marketFail(r);
  return NextResponse.json(r.data);
}
