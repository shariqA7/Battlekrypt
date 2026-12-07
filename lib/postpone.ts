// Postponing a tournament or session (pure: no database). Everything of the event moves later by the
// same amount; rooms that already had their ID and password lose them, because the details were for
// the old time.
import { cleanReason, REASON_MAX, REASON_MIN } from "@/lib/match-room-input";

export const MAX_POSTPONE_DAYS = 90;

export interface PostponeInput {
  newStartAt: Date;
  reason: string;
  /** a series: also move the later sessions by the same amount */
  shiftFollowing: boolean;
}

export function parsePostponeInput(raw: unknown): { ok: true; data: PostponeInput } | { ok: false; message: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, message: "Send the details as a JSON object." };
  const b = raw as Record<string, unknown>;
  const reason = cleanReason(b.reason);
  if (!reason) return { ok: false, message: `Give a reason (${REASON_MIN} to ${REASON_MAX} characters). Players are told it.` };
  const d = typeof b.newStartAt === "string" ? new Date(b.newStartAt) : null;
  if (!d || Number.isNaN(d.getTime())) return { ok: false, message: "Choose the new start date and time." };
  return { ok: true, data: { newStartAt: d, reason, shiftFollowing: b.shiftFollowing === true } };
}

export type DeltaResult = { ok: true; deltaMs: number } | { ok: false; error: "not_later" | "in_past" | "too_far" };

/** How far the event moves. Postponing only ever moves it later, to a time that hasn't passed. */
export function postponeDelta(oldStart: Date, newStart: Date, now: Date): DeltaResult {
  if (newStart <= now) return { ok: false, error: "in_past" };
  if (newStart <= oldStart) return { ok: false, error: "not_later" };
  const deltaMs = newStart.getTime() - oldStart.getTime();
  if (deltaMs > MAX_POSTPONE_DAYS * 86_400_000) return { ok: false, error: "too_far" };
  return { ok: true, deltaMs };
}

export const shiftBy = (d: Date, deltaMs: number) => new Date(d.getTime() + deltaMs);
export const shiftMaybe = (d: Date | null, deltaMs: number) => (d ? shiftBy(d, deltaMs) : null);

/**
 * A room's new start, and its new reveal time. The reveal keeps its distance from the start; if that
 * lands in the past (the event moved by less than the lead time) it is cleared, so the organizer sets
 * a fresh one instead of players seeing "waiting for the organizer" straight away.
 */
export function shiftedRoomTimes(
  room: { startAt: Date; revealAt: Date | null },
  deltaMs: number,
  now: Date
): { startAt: Date; revealAt: Date | null } {
  const reveal = shiftMaybe(room.revealAt, deltaMs);
  return { startAt: shiftBy(room.startAt, deltaMs), revealAt: reveal && reveal > now ? reveal : null };
}
