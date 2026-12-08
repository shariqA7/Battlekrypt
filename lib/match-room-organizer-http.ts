import { NextResponse } from "next/server";
import type { RoomError } from "@/lib/services/match-room-organizer";

const MESSAGES: Record<RoomError, [number, string]> = {
  not_found: [404, "Room not found."],
  validation_error: [400, "Check the room details and try again."],
  tournament_closed: [409, "This tournament is finished or cancelled, so its rooms can't be changed."],
  lan_no_room: [409, "This is a LAN event: players check in on site, so there are no room details."],
  map_not_found: [404, "That map isn't in this game's map list."],
  group_not_found: [404, "That group isn't part of this tournament."],
  stage_not_found: [404, "That stage isn't part of this tournament."],
  reissue_not_needed: [409, "This room hasn't opened yet, so just edit it instead of reissuing it."],
  has_results: [409, "This room has results saved. Clear them first (Results section), then delete the room."],
  room_limit: [403, "Your plan has no room left in this group. Upgrade to add more."],
  room_opened: [409, "This room has already opened for players, so it can't be deleted."],
  room_closed: [409, "This room was cancelled or finished, so it can't be edited."],
  reveal_in_past: [400, "The reveal time must be in the future."],
  reveal_not_later: [409, "The reveal time can only be moved later."],
  reveal_locked: [409, "The reveal time is locked while both the room ID and password are filled in. Clear one of them to change it."],
  reveal_after_start: [400, "The reveal time must be before the room's start time."],
  credentials_locked: [409, "The room already opened for players, so the ID and password can't be changed."],
  reveal_required_to_set_credentials: [409, "The reveal time has passed. Choose a new, later reveal time to add the details."],
  start_locked: [409, "The room already opened for players, so its start time can't be changed."],
  map_locked: [409, "The room already opened for players, so its map can't be changed."],
  bad_expiry: [400, "The expiry must be a whole number of minutes from 5 to 30."],
};

export function roomError(code: RoomError, message?: string) {
  const [status, fallback] = MESSAGES[code];
  // validation_error carries a specific message of its own
  return NextResponse.json({ error: { code, message: message ?? fallback } }, { status });
}
