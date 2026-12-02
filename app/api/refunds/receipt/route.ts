// POST /api/refunds/receipt — the payer says whether a refund marked as sent really arrived.
// body: { registrationId, received: boolean }
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { answerRefundReceipt } from "@/lib/services/refund-receipt";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: { code: "unauthorized", message: "Sign in first." } }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const r = await answerRefundReceipt(user.id, String(b.registrationId ?? ""), b.received);
  if ("error" in r) {
    const status = r.error === "not_found" ? 404 : r.error === "forbidden" ? 403 : r.error === "already_answered" ? 409 : 400;
    return NextResponse.json({ error: { code: r.error, message: r.message ?? "Could not save your answer." } }, { status });
  }
  return NextResponse.json(r.data);
}
