import { NextResponse } from "next/server";
import type { MapError } from "@/lib/services/tournament-maps";

const MESSAGES: Record<MapError, [number, string]> = {
  validation_error: [400, "Give the map a name (up to 60 characters). A picture must be uploaded through this form."],
  game_not_found: [404, "Game not found."],
  duplicate_name: [409, "This game already has a map with that name."],
  not_found: [404, "Map not found."],
};

export function mapError(code: MapError) {
  const [status, message] = MESSAGES[code];
  return NextResponse.json({ error: { code, message } }, { status });
}
