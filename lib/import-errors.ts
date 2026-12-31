// The error answers of the result-import routes. One place, so every screen gets the same words and codes.
// A failure from saving the results (saveMatchResults) is answered by lib/results-errors.ts.
import { NextResponse } from "next/server";
import { resultsErrorResponse } from "@/lib/results-errors";
import type { Fail } from "@/lib/services/result-import";

const MESSAGES: Record<string, [number, string]> = {
  not_found: [404, "Not found."],
  forbidden: [403, "Only the organizer of this tournament can do that."],
  closed: [409, "Results can't be entered for a draft or cancelled tournament."],
  results_closed: [409, "This group's results are closed. Reopen them under Qualification to change a result."],
  room_cancelled: [409, "This room was cancelled, so it has no results. Reissue it first."],
  not_draft: [409, "This import is already finished."],
  invalid: [400, "Check the details."],
  disabled: [503, "Screenshot import is switched off for now."],
  not_configured: [503, "Screenshot reading isn't set up yet. Please contact support."],
  // 402 is only a label for the popup: the screen shows "no more scans left" with the upgrade / buy-a-pack choice.
  no_scans: [402, "You have no screenshot scans left. Upgrade your plan or buy a pack of scans."],
  duplicate: [409, "You already added this screenshot."],
  bad_image: [400, "That image couldn't be used. Use a clear JPEG, PNG or WebP screenshot."],
  too_large: [413, "That image is too large."],
  model_failed: [502, "We couldn't read that screenshot right now. It was not counted. Please try again."],
  no_rows: [422, "No results have been read yet."],
  problems: [422, "Some results need fixing before they can be saved."],
};

export function importErrorResponse(fail: Fail) {
  const known = MESSAGES[fail.error as string];
  if (!known) return resultsErrorResponse(fail.error as never, fail.message);
  const [status, fallback] = known;
  return NextResponse.json(
    { error: { code: fail.error, message: fail.message ?? fallback, ...(fail.problems ? { problems: fail.problems } : {}) } },
    { status },
  );
}
