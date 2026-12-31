// POST /api/admin/scan-packs/:id/reject   { note? }  Declines the request (the note is shown to the organizer).
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-helpers";
import { rejectScanPack } from "@/lib/services/scan-packs";
import { scanPackError } from "@/lib/scan-pack-errors";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin("payments");
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => ({}));
  const result = await rejectScanPack((await params).id, auth.admin.id, body?.note);
  if ("error" in result) return scanPackError(result);
  return NextResponse.json({ ok: true });
}
