// Who goes through from the groups to the next stage (pure: no database).

export const TIE_BREAKERS = [
  { key: "wwcd", label: "Most match wins (Chicken Dinners)" },
  { key: "placement_points", label: "Highest placement points" },
  { key: "kills", label: "Most eliminations (kills)" },
  { key: "last_match_placement", label: "Best placement in the final match" },
] as const;

export type TieBreakerKey = (typeof TIE_BREAKERS)[number]["key"];

const KEYS = new Set<string>(TIE_BREAKERS.map((t) => t.key));

/** PUBG Mobile esports order. Teams still level after this need a played tie-break match, which the
 *  organizer arranges: the platform flags the tie instead of picking a winner. */
export const PUBG_MOBILE_TIE_BREAK_ORDER: TieBreakerKey[] = ["wwcd", "placement_points", "kills", "last_match_placement"];

export const labelForTieBreaker = (key: string) => TIE_BREAKERS.find((t) => t.key === key)?.label ?? key;

/** A list of known, distinct keys (order kept). Returns null if anything else was sent. */
export function parseTieBreakOrder(raw: unknown): TieBreakerKey[] | null {
  if (!Array.isArray(raw) || raw.length > TIE_BREAKERS.length) return null;
  const seen = new Set<string>();
  for (const k of raw) {
    if (typeof k !== "string" || !KEYS.has(k) || seen.has(k)) return null;
    seen.add(k);
  }
  return raw as TieBreakerKey[];
}

export const MAX_TOP_PER_GROUP = 50;

/** How many teams per group go through: a whole number from 1 to 50, or null for "advance by hand". */
export function parseTopPerGroup(raw: unknown): number | null | "bad" {
  if (raw === null || raw === "") return null;
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 1 && raw <= MAX_TOP_PER_GROUP ? raw : "bad";
}

/**
 * The stage the groups feed into: the first restricted stage after the opening (group) stage. Only
 * entries the organizer advanced may use a restricted stage, so it is where "top N per group" lands.
 */
export function qualificationTargetStage<T extends { order: number; restricted: boolean }>(stages: readonly T[]): T | null {
  const sorted = [...stages].sort((a, b) => a.order - b.order);
  return sorted.slice(1).find((s) => s.restricted) ?? null;
}

export interface GroupQualificationInput {
  /** the organizer closed this group's results */
  finalized: boolean;
  /** teams of the group already advanced into the target stage */
  qualified: number;
  /** teams per group that go through (null = advanced by hand) */
  slots: number | null;
}

export interface GroupQualificationView {
  status: "qualified" | "pending";
  /** placeholder tiles to draw after the qualified teams */
  placeholders: number;
}

/**
 * What a group shows publicly. Until the results are closed it says "qualification pending" and holds
 * a placeholder for every place still open; once closed it shows only the teams that went through.
 */
export function groupQualificationView(g: GroupQualificationInput): GroupQualificationView {
  if (g.finalized) return { status: "qualified", placeholders: 0 };
  return { status: "pending", placeholders: g.slots === null ? 0 : Math.max(0, g.slots - g.qualified) };
}

/** Eliminated is worked out, not stored: the group's results are closed, a next stage exists, and the team isn't in it. */
export function isEliminated(p: { groupFinalized: boolean; hasTargetStage: boolean; teamQualified: boolean }): boolean {
  return p.hasTargetStage && p.groupFinalized && !p.teamQualified;
}

export interface RankedTeam {
  registrationId: string;
  rank: number;
  /** matches the team has a result in; a team with none didn't play and can't qualify */
  played: number;
}

export interface QualifierPick {
  /** teams that go through without any doubt */
  qualified: string[];
  /** teams level on every tie-break across the cut line: the organizer must pick `slots` of them */
  tied: string[];
  slots: number;
}

/**
 * The top N of a group from its standings (best first). If teams level on every tie-break straddle the
 * cut line, they are returned as `tied` with the number of places left, instead of being picked at random.
 * Teams that played no match are never picked.
 */
export function pickQualifiers(standings: readonly RankedTeam[], n: number): QualifierPick {
  const eligible = standings.filter((s) => s.played > 0);
  if (eligible.length <= n) return { qualified: eligible.map((s) => s.registrationId), tied: [], slots: 0 };
  const cutRank = eligible[n - 1].rank;
  if (eligible[n].rank !== cutRank) return { qualified: eligible.slice(0, n).map((s) => s.registrationId), tied: [], slots: 0 };
  const above = eligible.filter((s) => s.rank < cutRank);
  const tied = eligible.filter((s) => s.rank === cutRank);
  return { qualified: above.map((s) => s.registrationId), tied: tied.map((s) => s.registrationId), slots: n - above.length };
}

/** The next team in line after those already through (for "promote next team"): several if they are level. */
export function nextInLine(standings: readonly RankedTeam[], advanced: ReadonlySet<string>): string[] {
  const rest = standings.filter((s) => s.played > 0 && !advanced.has(s.registrationId));
  if (rest.length === 0) return [];
  const best = rest[0].rank;
  return rest.filter((s) => s.rank === best).map((s) => s.registrationId);
}
