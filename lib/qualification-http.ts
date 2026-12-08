import { NextResponse } from "next/server";
import type { QualError } from "@/lib/services/group-qualification";

const MESSAGES: Record<QualError, [number, string]> = {
  not_found: [404, "Tournament not found."],
  closed: [409, "This tournament is finished or cancelled."],
  no_target_stage: [409, "Add a restricted stage after the group stage first."],
  validation_error: [400, "Check the values and try again."],
  not_announced: [409, "Announce the groups first."],
  group_not_found: [404, "That group isn't part of this tournament."],
  no_results: [409, "This group has no results yet."],
  tie_at_cut: [409, "Teams are level across the cut line."],
  not_closed: [409, "Close this group's results first."],
  nothing_to_promote: [409, "Every team that played is already through."],
};

export function qualError(code: QualError, message?: string, extra: Record<string, unknown> = {}) {
  const [status, fallback] = MESSAGES[code];
  return NextResponse.json({ error: { code, message: message ?? fallback, ...extra } }, { status });
}
