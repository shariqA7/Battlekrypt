// Battle-royale scoring, as pure rules (no database): a points table for placements, points per kill,
// the points a team earns in a match, and the standings across matches. Used by the results tables.
//
//   match points = placement points + kill points
//   placement points come from a table: index 0 = 1st place, 1 = 2nd, ... and 0 past the end of the table
//   standings are by total points; ties are broken, in order, by: wins (1st places), placement points, kills,
//   then the best finish in the last match. Teams equal on everything share a rank.

export interface Scoring {
  /** placement[0] is the points for 1st place, placement[1] for 2nd, and so on. Beyond the end: 0. */
  placement: number[];
  /** Points for each kill (elimination). */
  killPoints: number;
}

export const SCORING_LIMITS = { maxPlacements: 100, maxPoints: 1000, maxKills: 99, maxPlacement: 200 } as const;

const isWhole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n);

/** Reads a scoring table from untrusted input (a form, the admin screen, stored JSON). */
export function parseScoring(input: unknown): { ok: true; value: Scoring } | { ok: false; message: string } {
  if (!input || typeof input !== "object") return { ok: false, message: "Enter the points table." };
  const o = input as { placement?: unknown; killPoints?: unknown };
  if (!Array.isArray(o.placement) || o.placement.length === 0) return { ok: false, message: "Enter the points for at least 1st place." };
  if (o.placement.length > SCORING_LIMITS.maxPlacements) return { ok: false, message: `The points table can have at most ${SCORING_LIMITS.maxPlacements} places.` };
  const placement: number[] = [];
  for (const [i, raw] of o.placement.entries()) {
    const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
    if (!isWhole(n) || n < 0 || n > SCORING_LIMITS.maxPoints) return { ok: false, message: `Points for place ${i + 1} must be a whole number from 0 to ${SCORING_LIMITS.maxPoints}.` };
    placement.push(n);
  }
  const kraw = typeof o.killPoints === "string" && o.killPoints.trim() !== "" ? Number(o.killPoints) : o.killPoints;
  if (!isWhole(kraw) || kraw < 0 || kraw > SCORING_LIMITS.maxPoints) return { ok: false, message: `Points per kill must be a whole number from 0 to ${SCORING_LIMITS.maxPoints}.` };
  // Trailing zeros carry no information: 10,6,5,0,0 is the same table as 10,6,5.
  while (placement.length > 1 && placement[placement.length - 1] === 0) placement.pop();
  return { ok: true, value: { placement, killPoints: kraw } };
}

export const placementPoints = (s: Scoring, placement: number): number =>
  Number.isInteger(placement) && placement >= 1 ? s.placement[placement - 1] ?? 0 : 0;

export function scoreRow(s: Scoring, row: { placement: number; kills: number }) {
  const place = placementPoints(s, row.placement);
  const kill = Math.max(0, row.kills) * s.killPoints;
  return { placementPoints: place, killPoints: kill, total: place + kill };
}

/** A message when a match's rows can't be saved, or null. `teams` = how many teams are in the room. */
export function validateMatchRows(rows: { registrationId: string; placement: unknown; kills: unknown }[], teams: number): string | null {
  const seenTeam = new Set<string>();
  const seenPlace = new Map<number, string>();
  for (const r of rows) {
    if (seenTeam.has(r.registrationId)) return "A team appears twice in this match.";
    seenTeam.add(r.registrationId);
    if (!isWhole(r.placement) || r.placement < 1) return "Every team needs a placement (1 or more).";
    if (r.placement > Math.max(teams, 1)) return `Placement ${r.placement} is more than the ${teams} teams in this room.`;
    if (!isWhole(r.kills) || r.kills < 0 || r.kills > SCORING_LIMITS.maxKills) return `Kills must be a whole number from 0 to ${SCORING_LIMITS.maxKills}.`;
    if (seenPlace.has(r.placement)) return `Two teams have placement ${r.placement}. Each placement can be used once.`;
    seenPlace.set(r.placement, r.registrationId);
  }
  return null;
}

export interface MatchResultRow {
  registrationId: string;
  matchNumber: number;
  placement: number;
  kills: number;
}

export interface MatchCell extends MatchResultRow {
  placementPoints: number;
  killPoints: number;
  total: number;
}

export interface Standing {
  registrationId: string;
  rank: number;
  /** Results by match number; a team that didn't play a match has no entry. */
  matches: Record<number, MatchCell | undefined>;
  totalPoints: number;
  placementPoints: number;
  killPoints: number;
  kills: number;
  wins: number;
  played: number;
}

/**
 * Standings for a set of teams over some matches. Every team in `teamIds` appears, even with no results yet.
 * `order` breaks the last tie by a stable order (e.g. name) so the table never shuffles between reloads.
 */
export type TieKey = "wwcd" | "placement_points" | "kills" | "last_match_placement";

/** The order that splits teams level on total points unless the tournament sets its own (PUBG Mobile esports). */
export const DEFAULT_TIE_ORDER: readonly TieKey[] = ["wwcd", "placement_points", "kills", "last_match_placement"];

export function buildStandings(
  scoring: Scoring,
  teamIds: string[],
  results: MatchResultRow[],
  order: (id: string) => string = (id) => id,
  tieBreak: readonly string[] = DEFAULT_TIE_ORDER,
): Standing[] {
  const byTeam = new Map<string, Standing>();
  for (const id of teamIds) {
    byTeam.set(id, { registrationId: id, rank: 0, matches: {}, totalPoints: 0, placementPoints: 0, killPoints: 0, kills: 0, wins: 0, played: 0 });
  }
  let lastMatch = 0;
  for (const r of results) {
    const s = byTeam.get(r.registrationId);
    if (!s) continue; // a result for someone no longer in this table
    const sc = scoreRow(scoring, r);
    s.matches[r.matchNumber] = { ...r, ...sc };
    s.totalPoints += sc.total;
    s.placementPoints += sc.placementPoints;
    s.killPoints += sc.killPoints;
    s.kills += r.kills;
    s.played += 1;
    if (r.placement === 1) s.wins += 1;
    if (r.matchNumber > lastMatch) lastMatch = r.matchNumber;
  }
  const lastFinish = (s: Standing) => s.matches[lastMatch]?.placement ?? Number.MAX_SAFE_INTEGER;
  // Each key gives "a before b" as a negative number; keys the table doesn't know are skipped.
  const by: Record<string, (a: Standing, b: Standing) => number> = {
    wwcd: (a, b) => b.wins - a.wins,
    placement_points: (a, b) => b.placementPoints - a.placementPoints,
    kills: (a, b) => b.kills - a.kills,
    last_match_placement: (a, b) => lastFinish(a) - lastFinish(b),
  };
  const keys = tieBreak.filter((k) => k in by);
  const compare = (a: Standing, b: Standing) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    for (const k of keys) {
      const d = by[k](a, b);
      if (d !== 0) return d;
    }
    return 0;
  };
  const sorted = [...byTeam.values()].sort(
    (a, b) => compare(a, b) || (order(a.registrationId) < order(b.registrationId) ? -1 : order(a.registrationId) > order(b.registrationId) ? 1 : 0),
  );
  const same = (a: Standing, b: Standing) => compare(a, b) === 0;
  sorted.forEach((s, i) => { s.rank = i > 0 && same(sorted[i - 1], s) ? sorted[i - 1].rank : i + 1; });
  return sorted;
}

/** "1st", "2nd", "3rd", "11th" */
export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10 > 3 ? 0 : n % 10]}`;
}

// ---- Official scoring for the games that publish it ---------------------------------------------
// Each is the placement table plus points per kill from the publisher's tournament rules. Admin ->
// Games can change any of them, and fill in a game that isn't listed. An organizer can override them
// for a single tournament.
export interface ScoringPreset {
  scoring: Scoring;
  note: string;
}

const PUBG_TABLE: Scoring = { placement: [10, 6, 5, 4, 3, 2, 1, 1], killPoints: 1 };

export const SCORING_PRESETS: Record<string, ScoringPreset> = {
  "PUBG Mobile": { scoring: PUBG_TABLE, note: "PUBG Mobile esports rules: 10, 6, 5, 4, 3, 2, 1, 1 for 1st to 8th, then 0. 1 point per elimination." },
  "PUBG: Battlegrounds": { scoring: PUBG_TABLE, note: "PUBG Global Series rules: 10, 6, 5, 4, 3, 2, 1, 1 for 1st to 8th, then 0. 1 point per elimination." },
  "Free Fire": { scoring: { placement: [12, 9, 8, 7, 6, 5, 4, 3, 2, 1], killPoints: 1 }, note: "Garena Free Fire tournament rulebooks: 12, 9, 8, 7, 6, 5, 4, 3, 2, 1 for 1st to 10th, then 0. 1 point per kill." },
  "Apex Legends": { scoring: { placement: [12, 9, 7, 5, 4, 3, 3, 2, 2, 2, 1, 1, 1, 1, 1], killPoints: 1 }, note: "EA Apex Legends Global Series rules: 12, 9, 7, 5, 4, 3, 3, 2, 2, 2 for 1st to 10th, 1 for 11th to 15th, then 0. 1 point per kill." },
};

export const scoringPresetFor = (gameName: string): ScoringPreset | null => SCORING_PRESETS[gameName] ?? null;
