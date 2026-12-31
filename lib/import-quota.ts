// Result-screenshot import: the scan allowance (pure: no database, safe for browser code).
//
// One scan = one screenshot that actually reached the model. A plan gives a monthly allowance
// (Plan.limits.maxImportScansPerMonth, counted per calendar month in UTC); scans bought in packs are kept
// on the organizer and never expire. The plan's scans are spent first, then the pack's.
// Nothing is counted for a screenshot the browser rejected before upload, or one that failed on our side.
// The database side (atomic reserve / give back) is in lib/services/import-quota.ts.

/** Rule of thumb shown next to the scan count: a full lobby's results take about this many screenshots. */
export const SCANS_PER_MATCH_HINT = 8;

/** The month a scan is counted in, as "2026-12" (UTC). A new month simply starts at 0 used. */
export function usageMonth(now: Date = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** When the plan's scans come back: the first moment of next month (UTC). */
export function nextResetAt(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

export interface ImportBalance {
  planLimit: number; // the plan's scans per month (0 = the plan has no import)
  planUsed: number;
  planLeft: number;
  packLeft: number; // bought scans not used yet
  totalLeft: number;
  matchesLeft: number; // a rough "about N matches", from SCANS_PER_MATCH_HINT
  resetsAt: Date;
}

const whole = (n: number) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

export function computeBalance(input: { planLimit: number; planUsed: number; packScans: number; now?: Date }): ImportBalance {
  const planLimit = whole(input.planLimit);
  const planUsed = whole(input.planUsed);
  const packLeft = whole(input.packScans);
  const planLeft = Math.max(0, planLimit - planUsed);
  const totalLeft = planLeft + packLeft;
  return {
    planLimit,
    planUsed,
    planLeft,
    packLeft,
    totalLeft,
    matchesLeft: Math.floor(totalLeft / SCANS_PER_MATCH_HINT),
    resetsAt: nextResetAt(input.now),
  };
}

/** Which allowance the next scan comes from, or null when both are empty. */
export function nextSource(b: Pick<ImportBalance, "planLeft" | "packLeft">): "plan" | "pack" | null {
  if (b.planLeft > 0) return "plan";
  if (b.packLeft > 0) return "pack";
  return null;
}

/**
 * A batch bigger than what is left: the first `allowed` screenshots are read and the rest are held back
 * (the screen then shows the "no more scans" popup for them), instead of refusing the whole batch.
 */
export function splitBatch(selected: number, totalLeft: number): { allowed: number; blocked: number } {
  const n = whole(selected);
  const allowed = Math.min(n, whole(totalLeft));
  return { allowed, blocked: n - allowed };
}
