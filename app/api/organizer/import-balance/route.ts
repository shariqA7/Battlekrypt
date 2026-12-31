// GET /api/organizer/import-balance
//     The organizer's screenshot scans: the plan's monthly allowance and how much is used, scans bought in packs,
//     the total left, about how many matches that is, and when the plan's scans come back.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { getImportBalance } from "@/lib/services/import-quota";

export async function GET() {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  return NextResponse.json(await getImportBalance(auth.organizerProfile.id));
}
