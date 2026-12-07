import { NextResponse } from "next/server";
import type { PostponeError } from "@/lib/services/postpone";

const MESSAGES: Record<PostponeError, [number, string]> = {
  not_found: [404, "Tournament not found."],
  closed: [409, "This tournament is finished or cancelled."],
  no_start: [409, "This tournament has no start time to postpone."],
  validation_error: [400, "Check the details and try again."],
  not_later: [400, "Postponing moves the start later. Pick a time after the current start."],
  in_past: [400, "The new start must be in the future."],
  too_far: [400, "A tournament can be postponed by at most 90 days at a time."],
  start_taken: [409, "Another session in this series already starts at that time."],
};

export function postponeError(code: PostponeError, message?: string) {
  const [status, fallback] = MESSAGES[code];
  return NextResponse.json({ error: { code, message: message ?? fallback } }, { status });
}
