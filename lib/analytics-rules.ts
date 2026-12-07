// Organizer analytics: the pure rules (no database, no React). Date ranges, how time is bucketed, percentages
// and CSV output. CSV cells that start with = + - or @ are defused, because a spreadsheet would run them as a formula.

export const ANALYTICS_RANGES = ["30d", "90d", "365d", "all"] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];
export const RANGE_LABEL: Record<AnalyticsRange, string> = { "30d": "Last 30 days", "90d": "Last 90 days", "365d": "Last 12 months", all: "All time" };
export const ANALYTICS_TYPES = ["tournament", "league", "scrim"] as const;
export type Bucket = "day" | "week" | "month";

const DAY = 86400_000;

export function parseRange(v: unknown): AnalyticsRange {
  return ANALYTICS_RANGES.includes(v as AnalyticsRange) ? (v as AnalyticsRange) : "30d";
}

/** The first moment of the range (the end is always "now"). "all" starts in 2000. */
export function rangeStart(range: AnalyticsRange, now: Date): Date {
  if (range === "all") return new Date("2000-01-01T00:00:00Z");
  return new Date(now.getTime() - (range === "30d" ? 30 : range === "90d" ? 90 : 365) * DAY);
}

/** Short ranges are shown per day, a quarter per week, longer ones per month. */
export function bucketFor(range: AnalyticsRange): Bucket {
  return range === "30d" ? "day" : range === "90d" ? "week" : "month";
}

/** Start of the bucket a moment falls in, in UTC (matches date_trunc in the database). */
export function bucketStart(d: Date, bucket: Bucket): Date {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  if (bucket === "week") x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); // Monday
  if (bucket === "month") x.setUTCDate(1);
  return x;
}

/** Every bucket from the range start to now, so a quiet week still shows as zero. */
export function bucketKeys(from: Date, to: Date, bucket: Bucket): string[] {
  const out: string[] = [];
  let cur = bucketStart(from, bucket);
  const end = bucketStart(to, bucket).getTime();
  while (cur.getTime() <= end && out.length < 400) {
    out.push(cur.toISOString().slice(0, 10));
    const n = new Date(cur);
    if (bucket === "day") n.setUTCDate(n.getUTCDate() + 1);
    else if (bucket === "week") n.setUTCDate(n.getUTCDate() + 7);
    else n.setUTCMonth(n.getUTCMonth() + 1);
    cur = n;
  }
  return out;
}

export const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
export const round2 = (n: number) => Math.round(n * 100) / 100;

// ---- CSV ----
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // never let a cell be read as a formula
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A CSV file as text, with a byte-order mark so Excel reads UTF-8 names correctly. */
export function toCsv(columns: { key: string; label: string }[], rows: Record<string, unknown>[]): string {
  const head = columns.map((c) => csvCell(c.label)).join(",");
  const body = rows.map((r) => columns.map((c) => csvCell(r[c.key])).join(","));
  return `\uFEFF${[head, ...body].join("\r\n")}\r\n`;
}

/** Whether a plan includes the advanced analytics (the plan flag). */
export const hasAdvancedAnalytics = (limits: { advancedAnalytics?: boolean }) => limits.advancedAnalytics === true;
