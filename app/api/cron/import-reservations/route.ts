// Daily job (see vercel.json): gives back scans that were held for a screenshot whose read never finished
// (the server was cut off mid-call). The import screen also does this for the organizer on their next upload;
// this catches organizers who never come back.
//
// Call with:  Authorization: Bearer $CRON_SECRET   (Vercel Cron sends it itself)
import { NextResponse } from "next/server";
import { releaseStaleReservations } from "@/lib/services/result-import";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: { code: "unauthorized", message: "Unauthorized." } }, { status: 401 });
  }
  const released = await releaseStaleReservations({ olderThanMinutes: 10 });
  return NextResponse.json({ ok: true, released });
}
