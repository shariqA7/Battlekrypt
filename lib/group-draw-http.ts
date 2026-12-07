import { NextResponse } from "next/server";
import type { DrawError } from "@/lib/services/group-draw";

const MESSAGES: Record<DrawError, [number, string]> = {
  not_found: [404, "Tournament not found."],
  closed: [409, "This tournament is finished or cancelled."],
  already_published: [409, "The groups are already announced."],
  not_published: [409, "The groups aren't announced."],
  no_entries: [409, "No approved entries to draw yet."],
  invalid: [400, "Check the numbers and try again."],
  not_enough_seats: [409, "The groups are too small for the approved teams."],
  no_groups: [409, "Draw the groups first."],
  unassigned: [409, "Some approved teams are not in a group yet."],
};

export function drawError(code: DrawError, message?: string) {
  const [status, fallback] = MESSAGES[code];
  return NextResponse.json({ error: { code, message: message ?? fallback } }, { status });
}
