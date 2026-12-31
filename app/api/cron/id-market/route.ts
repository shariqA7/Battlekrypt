// Job (see vercel.json): settles auctions that ended and deals that timed out, and bills any sale fee whose invoice
// could not be made at the time. Nothing depends on this firing on time (listings settle themselves when opened), so
// once a day is enough; run it more often if you like.
//
// Call with:  Authorization: Bearer $CRON_SECRET   (Vercel Cron sends it itself)
import { NextResponse } from "next/server";
import { runIdMarketJobs } from "@/lib/services/id-market";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: { code: "unauthorized", message: "Unauthorized." } }, { status: 401 });
  }
  return NextResponse.json({ ok: true, ...(await runIdMarketJobs(new Date())) });
}
