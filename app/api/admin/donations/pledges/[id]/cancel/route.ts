// POST /api/admin/donations/pledges/:id/cancel — { note? } end a donor's monthly gift. The donor is told.
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-helpers";
import { adminCancelPledge } from "@/lib/services/donation-pledges";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin("donations");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const b = await request.json().catch(() => ({}));
  const r = await adminCancelPledge(auth.admin.id, id, typeof b.note === "string" ? b.note : undefined);
  if ("error" in r) return NextResponse.json({ error: { code: "not_found", message: "That monthly gift isn't active any more." } }, { status: 404 });
  return NextResponse.json(r.data);
}
