// Rules for a MatchRoom's credentials (pure: no database, so the same checks run on the server and in
// the player's countdown). The clock decides whether credentials are waiting, live or expired; only
// "forfeited" and "completed" are stored states.
//
//   before revealAt            -> "countdown"   (players see a disabled button and a timer)
//   revealAt passed, no ID/pw  -> "awaiting"    (organizer missed it: players see "organizer is adding details")
//   revealAt .. +expiry        -> "live"        (ID and password are served)
//   after the expiry           -> "expired"     (the server stops serving them)

export const MIN_EXPIRY_MINUTES = 5;
export const MAX_EXPIRY_MINUTES = 30;
export const DEFAULT_EXPIRY_MINUTES = 15;

export interface MatchRoomLike {
  state: "active" | "forfeited" | "completed";
  startAt?: Date | null;
  roomId: string | null;
  roomPassword: string | null;
  revealAt: Date | null;
  expiryMinutes: number;
}

export type MatchRoomPhase =
  | "forfeited"
  | "completed"
  | "not_scheduled"
  | "countdown"
  | "awaiting"
  | "live"
  | "expired";

export function hasCredentials(r: Pick<MatchRoomLike, "roomId" | "roomPassword">): boolean {
  return !!r.roomId?.trim() && !!r.roomPassword?.trim();
}

export function expiresAt(r: Pick<MatchRoomLike, "revealAt" | "expiryMinutes">): Date | null {
  return r.revealAt ? new Date(r.revealAt.getTime() + r.expiryMinutes * 60_000) : null;
}

/** The phase from plain facts, so the server and the player's screen share one definition. */
export function phaseOf(
  state: MatchRoomLike["state"],
  credentialsSet: boolean,
  revealAt: Date | null,
  expires: Date | null,
  now: Date
): MatchRoomPhase {
  if (state === "forfeited") return "forfeited";
  if (state === "completed") return "completed";
  if (!revealAt) return "not_scheduled";
  if (now < revealAt) return "countdown";
  if (!credentialsSet) return "awaiting";
  return now < expires! ? "live" : "expired";
}

export function matchRoomPhase(r: MatchRoomLike, now: Date): MatchRoomPhase {
  return phaseOf(r.state, hasCredentials(r), r.revealAt, expiresAt(r), now);
}

/**
 * A team sees the matches of ITS group, plus matches that belong to no group (a session without
 * groups, where everyone plays everything). Other groups' rooms are never listed or served.
 */
export function roomVisibleToGroup(roomGroupId: string | null, viewerGroupId: string | null): boolean {
  return roomGroupId === null || roomGroupId === viewerGroupId;
}

/** The one question the server asks before it returns an ID and password. */
export function credentialsServable(r: MatchRoomLike, now: Date): boolean {
  return matchRoomPhase(r, now) === "live";
}

export function secondsUntil(target: Date, now: Date): number {
  return Math.max(0, Math.ceil((target.getTime() - now.getTime()) / 1000));
}

export function validExpiryMinutes(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= MIN_EXPIRY_MINUTES && (n as number) <= MAX_EXPIRY_MINUTES;
}

export type RuleError =
  | "room_closed" // forfeited / completed
  | "reveal_in_past"
  | "reveal_not_later" // the reveal time may only move later
  | "reveal_locked" // ID and password are both set
  | "reveal_after_start" // the details must come out before the match starts
  | "credentials_locked" // already revealed
  | "reveal_required_to_set_credentials" // reveal time passed with nothing set: pick a new one in the same save
  | "start_locked" // the room is already open or finished
  | "map_locked" // the room is already open or finished
  | "reissue_not_needed" // the room hasn't opened yet: just edit it
  | "bad_expiry";

export interface RoomEdit {
  roomId?: string | null;
  roomPassword?: string | null;
  revealAt?: Date | null;
  expiryMinutes?: number;
  startAt?: Date;
  /** true when the edit swaps the map */
  mapChanged?: boolean;
}

/**
 * Whether the organizer may apply `edit` to the room right now. Returns null when it is allowed.
 *  - Reveal time: can only move LATER, and only while the ID or password is still empty. Once both
 *    are set it is locked (and certainly once revealed).
 *  - ID / password: can be fixed (typos) until the reveal moment. After that they are locked.
 *  - If the reveal time has passed and nothing was set, credentials may only be added together with a
 *    new, later reveal time.
 *  - Start time and map: can change until the room opens; after that the match is fixed.
 *  - The reveal time must not be after the start time.
 */
export function checkRoomEdit(r: MatchRoomLike, edit: RoomEdit, now: Date): RuleError | null {
  if (r.state !== "active") return "room_closed";
  if (edit.expiryMinutes !== undefined && !validExpiryMinutes(edit.expiryMinutes)) return "bad_expiry";

  const revealPassed = !!r.revealAt && now >= r.revealAt;
  const opened = revealPassed && hasCredentials(r); // live or expired: players have seen (or could see) it
  const touchesCreds = edit.roomId !== undefined || edit.roomPassword !== undefined;
  const nextReveal = edit.revealAt;
  const touchesReveal = nextReveal !== undefined;

  if (edit.startAt !== undefined && opened) return "start_locked";
  if (edit.mapChanged && opened) return "map_locked";

  if (touchesReveal) {
    if (hasCredentials(r)) return "reveal_locked";
    if (nextReveal !== null) {
      if (nextReveal <= now) return "reveal_in_past";
      if (r.revealAt && nextReveal <= r.revealAt) return "reveal_not_later";
    }
  }

  if (touchesCreds) {
    if (opened) return "credentials_locked";
    if (revealPassed && !touchesReveal) return "reveal_required_to_set_credentials";
  }

  const effectiveReveal = touchesReveal ? nextReveal : r.revealAt;
  const effectiveStart = edit.startAt ?? r.startAt ?? null;
  if (effectiveReveal && effectiveStart && effectiveReveal > effectiveStart) return "reveal_after_start";
  return null;
}

/** Drops the fields that already have the submitted value, so saving an untouched form changes nothing
 *  (and a locked field that wasn't edited doesn't trip its lock). */
export function dropUnchanged(r: MatchRoomLike, edit: RoomEdit): RoomEdit {
  const out: RoomEdit = { ...edit };
  const same = (a: Date | null | undefined, b: Date | null | undefined) => (a?.getTime() ?? null) === (b?.getTime() ?? null);
  if (out.roomId !== undefined && (out.roomId ?? null) === (r.roomId ?? null)) delete out.roomId;
  if (out.roomPassword !== undefined && (out.roomPassword ?? null) === (r.roomPassword ?? null)) delete out.roomPassword;
  if (out.revealAt !== undefined && same(out.revealAt, r.revealAt)) delete out.revealAt;
  if (out.startAt !== undefined && same(out.startAt, r.startAt ?? null)) delete out.startAt;
  if (out.expiryMinutes !== undefined && out.expiryMinutes === r.expiryMinutes) delete out.expiryMinutes;
  return out;
}

/** A room can be removed only while nobody has been shown its details. */
export function canDeleteRoom(r: MatchRoomLike, now: Date): boolean {
  const p = matchRoomPhase(r, now);
  return p === "not_scheduled" || p === "countdown" || p === "awaiting";
}

/** An active room whose ID or password the organizer still owes. */
export function needsDetails(r: MatchRoomLike, now: Date): boolean {
  if (r.state !== "active" || hasCredentials(r)) return false;
  const p = matchRoomPhase(r, now);
  return p === "not_scheduled" || p === "countdown" || p === "awaiting";
}

/** The player-facing line for each phase of an unrevealed room (the countdown itself is drawn client-side). */
export function phaseLabel(p: MatchRoomPhase): string {
  switch (p) {
    case "countdown": return "Room opens soon";
    case "awaiting": return "Organizer is adding the room details";
    case "live": return "Room is open: join before it expires";
    case "expired": return "Room details expired";
    case "forfeited": return "This room was cancelled";
    case "completed": return "Match finished";
    default: return "Reveal time not set yet";
  }
}

/** Whether a group (or a session without groups) already has as many rooms as the plan allows. */
export function roomLimitReached(limit: number | null, existing: number): boolean {
  return limit !== null && existing >= limit;
}

export function roomLimitMessage(limit: number | null): string {
  if (limit === null) return "";
  return limit === 0
    ? "Your plan doesn't include match rooms. Upgrade to add them."
    : `Your plan allows ${limit} room${limit === 1 ? "" : "s"} per group (or per session when there are no groups). Upgrade to add more.`;
}

/**
 * Reissue = the organizer missed the window (the reveal time passed with no ID and password, or the
 * details expired or were used up) and starts the room again with new details. Only for a room that
 * has had its moment, or one that was cancelled. A room that hasn't opened yet is simply edited.
 */
export function checkReissue(r: MatchRoomLike, now: Date): RuleError | null {
  if (r.state === "completed") return "room_closed";
  if (r.state === "forfeited") return null;
  const p = matchRoomPhase(r, now);
  return p === "awaiting" || p === "live" || p === "expired" ? null : "reissue_not_needed";
}

/** The new start and reveal time of a reissue: both in the future, the reveal not after the start. */
export function reissueTimesError(now: Date, startAt: Date, revealAt: Date): "start_in_past" | "reveal_in_past" | "reveal_after_start" | null {
  if (startAt <= now) return "start_in_past";
  if (revealAt <= now) return "reveal_in_past";
  if (revealAt > startAt) return "reveal_after_start";
  return null;
}
