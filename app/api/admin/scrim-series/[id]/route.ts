// PATCH /api/admin/scrim-series/:id — { action: "pause" | "resume" | "end", note? }
// An admin steps in on any series. The organizer is told.
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-helpers";
import { adminSetSeriesStatus } from "@/lib/services/scrim-series";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin("series");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const b = await request.json().catch(() => ({}));
  if (b.action !== "pause" && b.action !== "resume" && b.action !== "end") {
    return NextResponse.json({ error: { code: "validation_error", message: "Choose pause, resume or end." } }, { status: 400 });
  }
  const r = await adminSetSeriesStatus(auth.admin.id, id, b.action, b.note);
  if ("error" in r) {
    const status = r.error === "not_found" ? 404 : 409;
    return NextResponse.json({ error: { code: r.error, message: ("message" in r && r.message) || "Series not found." } }, { status });
  }
  return NextResponse.json(r.data);
}
