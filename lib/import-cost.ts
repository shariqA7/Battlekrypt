// Result-screenshot import: what the reads really cost (pure: no database). Feeds the admin's cost view, so
// the monthly scans per plan and the pack price can be set against real spending.

export interface CostRow {
  status: string; // reserved | done | failed
  source: string; // plan | pack
  costUsd: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  organizerId: string;
  orgName: string;
}

export interface CostSummary {
  read: number; // screenshots read (the scans used)
  failed: number; // given back, not counted
  inFlight: number;
  fromPlan: number;
  fromPacks: number;
  costUsd: number;
  avgCostUsd: number; // per scan read, 0 when none
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  topOrganizers: { organizerId: string; orgName: string; scans: number; costUsd: number }[];
}

const n = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

export function summarizeImages(rows: readonly CostRow[], topN = 10): CostSummary {
  const s: CostSummary = { read: 0, failed: 0, inFlight: 0, fromPlan: 0, fromPacks: 0, costUsd: 0, avgCostUsd: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, topOrganizers: [] };
  const per = new Map<string, { orgName: string; scans: number; costUsd: number }>();
  for (const r of rows) {
    if (r.status === "failed") { s.failed++; continue; }
    if (r.status !== "done") { s.inFlight++; continue; }
    s.read++;
    if (r.source === "pack") s.fromPacks++; else s.fromPlan++;
    s.costUsd += n(r.costUsd);
    s.inputTokens += n(r.inputTokens);
    s.outputTokens += n(r.outputTokens);
    s.cacheReadTokens += n(r.cacheReadTokens);
    const o = per.get(r.organizerId) ?? { orgName: r.orgName, scans: 0, costUsd: 0 };
    o.scans++; o.costUsd += n(r.costUsd);
    per.set(r.organizerId, o);
  }
  s.costUsd = round6(s.costUsd);
  s.avgCostUsd = s.read > 0 ? round6(s.costUsd / s.read) : 0;
  s.topOrganizers = [...per].map(([organizerId, o]) => ({ organizerId, orgName: o.orgName, scans: o.scans, costUsd: round6(o.costUsd) }))
    .sort((a, b) => b.scans - a.scans || b.costUsd - a.costUsd).slice(0, topN);
  return s;
}

/** "$0.0004" for tiny amounts, "$12.34" for larger ones. */
export function usdLabel(v: number): string {
  if (v === 0) return "$0";
  return v < 1 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`;
}
