// Daily job (see vercel.json): tops up every running scrim series so its next two weeks of
// sessions exist, settles cancelled sessions whose players didn't choose in time, and counts refunds that nobody disputed within a week as received. Safe to run any number of times; it never creates a session twice.
//
// Call with:  Authorization: Bearer $CRON_SECRET   (Vercel Cron sends it itself)
import { NextResponse } from "next/server";
import { generateAllSeries } from "@/lib/services/scrim-series";
import { processExpiredChoices } from "@/lib/services/series-booking";
import { acknowledgeOldRefunds } from "@/lib/services/refund-receipt";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: { code: "unauthorized", message: "Unauthorized." } }, { status: 401 });
  }
  const now = new Date();
  // Also settle cancelled sessions whose players didn't choose in time (moved to the next session, or refunded).
  return NextResponse.json({ ok: true, ...(await generateAllSeries(now)), choices: await processExpiredChoices(now), refunds: await acknowledgeOldRefunds(now) });
}
