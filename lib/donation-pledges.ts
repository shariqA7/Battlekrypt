// Monthly donation pledges (pure rules, no database).
// There is no payment gateway for gifts, so nothing is charged automatically: a pledge is a promise plus
// reminders. Each month the donor is reminded, pays outside the app, uploads proof, and an admin approves it
// like any other donation. A donor who stops responding is paused, never chased forever.

export const REMINDER_EVERY_DAYS = 3;
export const MAX_REMINDERS = 3;
export const MAX_ACTIVE_PLEDGES = 5;
const DAY_MS = 86_400_000;

/** Same day next month, clamped to the end of a short month (31 Jan + 1 month = 28/29 Feb). UTC. */
export function addMonths(d: Date, months: number): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
}

/** After a payment is approved: the next gift is one month after the one that was due, but never in the past (a donor who was a few months late isn't asked to catch up). */
export function nextDueAfterPayment(dueAt: Date, now: Date): Date {
  const next = addMonths(dueAt, 1);
  return next.getTime() > now.getTime() ? next : addMonths(now, 1);
}

export type ReminderAction = "none" | "remind" | "pause";

export function reminderAction(
  p: { status: string; nextDueAt: Date; remindersSent: number; lastRemindedAt: Date | null; hasPending: boolean },
  now: Date
): ReminderAction {
  if (p.status !== "active" || p.hasPending) return "none"; // a payment is already waiting for approval
  if (p.nextDueAt.getTime() > now.getTime()) return "none";
  const waitedLongEnough = !p.lastRemindedAt || now.getTime() - p.lastRemindedAt.getTime() >= REMINDER_EVERY_DAYS * DAY_MS;
  if (p.remindersSent >= MAX_REMINDERS) return waitedLongEnough ? "pause" : "none";
  return waitedLongEnough ? "remind" : "none";
}

/** A positive amount with at most two decimals, or null. */
export function cleanPledgeAmount(v: unknown, max = 10_000_000): number | null {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > max) return null;
  if (Math.abs(Math.round(n * 100) - n * 100) > 1e-6) return null;
  return n;
}

export type PledgeAction = "pause" | "resume" | "cancel" | "amount";
export function isPledgeAction(v: unknown): v is PledgeAction {
  return v === "pause" || v === "resume" || v === "cancel" || v === "amount";
}
