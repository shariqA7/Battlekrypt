// POST /api/admin/scan-packs/:id/approve   Adds the pack's scans to the organizer and records the payment.
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-helpers";
import { approveScanPack } from "@/lib/services/scan-packs";
import { scanPackError } from "@/lib/scan-pack-errors";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin("payments");
  if ("response" in auth) return auth.response;
  const result = await approveScanPack((await params).id, auth.admin.id);
  if ("error" in result) return scanPackError(result);
  return NextResponse.json({ ok: true, scans: result.data.scans });
}
