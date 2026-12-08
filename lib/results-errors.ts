import { NextResponse } from "next/server";
import type { ResultsError } from "@/lib/services/match-results";

const MESSAGES: Record<ResultsError, [number, string]> = {
  not_found: [404, "Not found."],
  forbidden: [403, "Only the organizer of this tournament can do that."],
  closed: [409, "Results can't be entered for a draft or cancelled tournament."],
  no_scoring: [409, "This game has no points table yet. Set one under Points system."],
  invalid: [400, "Check the details."],
  not_in_group: [400, "A team in these results isn't an approved entry of this group."],
  results_closed: [409, "This group's results are closed. Reopen them under Qualification to change a result."],
  room_cancelled: [409, "This room was cancelled, so it has no results. Reissue it first."],
  nothing_to_publish: [409, "There are no results to publish yet."],
};

export function resultsErrorResponse(error: ResultsError, message?: string) {
  const [status, fallback] = MESSAGES[error] ?? [400, "Couldn't do that."];
  return NextResponse.json({ error: { code: error, message: message ?? fallback } }, { status });
}
