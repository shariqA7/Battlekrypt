// The wait before joining a session again after cancelling it at no cost (a full refund, or a free entry).
// Pure, so it is easy to test. Missing a session never causes a wait: an empty seat is the organizer's to
// refill, and a player who wants to waste one may still join the next.
export const REJOIN_DEFAULTS = { rejoinCooldownHours: 2 } as const;
export const REJOIN_LIMITS = { rejoinCooldownHours: { min: 0, max: 720 } } as const;
/** The wait always ends at least this long before the start, so there is always time to join again. */
export const REJOIN_BUFFER_MINUTES = 60;

const HOUR = 3_600_000;

/** When the player may join again, or null if they may now. Never later than the start minus the buffer. */
export function rejoinBlock(
  cancelledAt: Date | null, start: Date | null, now: Date, waitHours: number,
): { until: Date } | null {
  if (!cancelledAt || waitHours <= 0) return null;
  let until = cancelledAt.getTime() + waitHours * HOUR;
  if (start) until = Math.min(until, start.getTime() - REJOIN_BUFFER_MINUTES * 60_000);
  return until > now.getTime() ? { until: new Date(until) } : null;
}
