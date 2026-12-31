// Daily job (see vercel.json): reminds donors whose monthly gift is due, and pauses a pledge whose reminders
// went unanswered. Safe to run any number of times: a reminder is only counted once.
//
// Call with:  Authorization: Bearer $CRON_SECRET   (Vercel Cron sends it itself)
import { NextResponse } from "next/server";
import { runPledgeReminders } from "@/lib/services/donation-pledges";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: { code: "unauthorized", message: "Unauthorized." } }, { status: 401 });
  }
  return NextResponse.json({ ok: true, ...(await runPledgeReminders(new Date())) });
}
