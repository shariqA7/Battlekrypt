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
  | "credentials_locked" // already revealed: use Reissue
  | "reveal_required_to_set_credentials" // reveal time passed with nothing set: pick a new one in the same save
  | "bad_expiry";

export interface RoomEdit {
  roomId?: string | null;
  roomPassword?: string | null;
  revealAt?: Date | null;
  expiryMinutes?: number;
}

/**
 * Whether the organizer may apply `edit` to the room right now. Returns null when it is allowed.
 *  - Reveal time: can only move LATER, and only while the ID or password is still empty. Once both
 *    are set it is locked (and certainly once revealed).
 *  - ID / password: can be fixed (typos) until the reveal moment. After that, only Reissue changes them.
 *  - If the reveal time has passed and nothing was set, credentials may only be added together with a
 *    new, later reveal time.
 */
export function checkRoomEdit(r: MatchRoomLike, edit: RoomEdit, now: Date): RuleError | null {
  if (r.state !== "active") return "room_closed";
  if (edit.expiryMinutes !== undefined && !validExpiryMinutes(edit.expiryMinutes)) return "bad_expiry";

  const revealPassed = !!r.revealAt && now >= r.revealAt;
  const touchesCreds = edit.roomId !== undefined || edit.roomPassword !== undefined;
  const nextReveal = edit.revealAt;
  const touchesReveal = nextReveal !== undefined;

  if (touchesReveal) {
    if (hasCredentials(r)) return "reveal_locked";
    if (nextReveal !== null) {
      if (nextReveal <= now) return "reveal_in_past";
      if (r.revealAt && nextReveal <= r.revealAt) return "reveal_not_later";
    }
  }

  if (touchesCreds) {
    if (revealPassed && hasCredentials(r)) return "credentials_locked";
    if (revealPassed && !touchesReveal) return "reveal_required_to_set_credentials";
  }
  return null;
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
