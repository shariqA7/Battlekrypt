// GET  /api/organizer/scan-packs   The pack offer (size, price, whether it is for sale), the organizer's scan
//                                  balance and their recent pack requests.
// POST /api/organizer/scan-packs   { packs, proofUrl, reference }  Buy scans: an admin reviews the payment proof.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { banGuard } from "@/lib/services/bans";
import { getImportBalance } from "@/lib/services/import-quota";
import { getPackOffer, listMyScanPackRequests, requestScanPack } from "@/lib/services/scan-packs";
import { scanPackError } from "@/lib/scan-pack-errors";

export async function GET() {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const [offer, balance, requests] = await Promise.all([
    getPackOffer(),
    getImportBalance(auth.organizerProfile.id),
    listMyScanPackRequests(auth.organizerProfile.id),
  ]);
  return NextResponse.json({ offer, balance, requests });
}

export async function POST(request: Request) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const banned = await banGuard(auth.organizerProfile.userId);
  if (banned) return banned;
  const body = await request.json().catch(() => ({}));
  const result = await requestScanPack(auth.organizerProfile.userId, { packs: body.packs, proofUrl: body.proofUrl, reference: body.reference });
  if ("error" in result) return scanPackError(result);
  return NextResponse.json(result.data, { status: 201 });
}
