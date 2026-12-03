// PATCH /api/organizer/scrim-series/:id
//   { action: "pause" | "resume" | "end" }
//   { action: "edit", ...the fields to change }  (see updateSeries in lib/services/scrim-series.ts)
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { setSeriesStatus, updateSeries } from "@/lib/services/scrim-series";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const b = await request.json().catch(() => ({}));
  if (b.action === "edit") {
    const { action: _a, ...changes } = b;
    void _a;
    const e = await updateSeries(auth.organizerProfile.userId, id, changes);
    if ("error" in e) {
      const status = e.error === "not_found" ? 404 : e.error === "forbidden" ? 403 : e.error === "invalid_status" ? 409 : 400;
      return NextResponse.json({ error: { code: e.error, message: ("message" in e && e.message) || "Could not save the changes." } }, { status });
    }
    return NextResponse.json(e.data);
  }
  if (b.action !== "pause" && b.action !== "resume" && b.action !== "end") {
    return NextResponse.json({ error: { code: "validation_error", message: "Choose pause, resume, end or edit." } }, { status: 400 });
  }
  const r = await setSeriesStatus(auth.organizerProfile.userId, id, b.action);
  if ("error" in r) {
    const status = r.error === "not_found" ? 404 : r.error === "forbidden" ? 403 : 409;
    return NextResponse.json({ error: { code: r.error, message: "message" in r && r.message ? r.message : "Series not found." } }, { status });
  }
  return NextResponse.json(r.data);
}
