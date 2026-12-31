// PATCH /api/admin/import-settings   { importEnabled?, scanPackSize?, scanPackPriceAmount?, scanPackPriceCurrency? }
//       The result-import on/off switch and the scan pack offer. Only the fields sent change.
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-helpers";
import { updateImportSettings } from "@/lib/services/scan-packs";
import { scanPackError } from "@/lib/scan-pack-errors";

export async function PATCH(request: Request) {
  const auth = await requireAdmin("payments");
  if ("response" in auth) return auth.response;
  const result = await updateImportSettings(auth.admin.id, await request.json().catch(() => null));
  if ("error" in result) return scanPackError(result);
  return NextResponse.json(result.data);
}
