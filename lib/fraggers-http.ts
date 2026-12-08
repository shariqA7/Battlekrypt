import { NextResponse } from "next/server";
import type { FraggersError } from "@/lib/services/fraggers";

const MESSAGES: Record<FraggersError, [number, string]> = {
  not_found: [404, "Tournament not found."],
  closed: [409, "This tournament was cancelled."],
  invalid: [400, "Check the details and try again."],
  not_in_tournament: [400, "A player in this request isn't part of this tournament."],
  duplicate_names: [409, "Two players would share an in-game name."],
};

export function fraggersErrorResponse(code: FraggersError, message?: string) {
  const [status, fallback] = MESSAGES[code];
  return NextResponse.json({ error: { code, message: message ?? fallback } }, { status });
}
