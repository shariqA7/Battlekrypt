import { NextResponse } from "next/server";
import type { QualError } from "@/lib/services/group-qualification";

const MESSAGES: Record<QualError, [number, string]> = {
  not_found: [404, "Tournament not found."],
  closed: [409, "This tournament is finished or cancelled."],
  no_target_stage: [409, "Add a restricted stage after the group stage first."],
  validation_error: [400, "Check the values and try again."],
  not_announced: [409, "Announce the groups first."],
  group_not_found: [404, "That group isn't part of this tournament."],
};

export function qualError(code: QualError, message?: string) {
  const [status, fallback] = MESSAGES[code];
  return NextResponse.json({ error: { code, message: message ?? fallback } }, { status });
}
