// Player stats (pure: no database). The service loads a player's entries and matches, and this file turns
// them into numbers and CSV text. Free players get the basics; the extended view and the CSV export are a
// paid-plan perk (Plan.limits.extendedStats). Nothing competitive is ever gated by the plan.

export interface MatchRow {
  matchNo: number | null;
  matchName: string | null;
  at: Date | null;
  /** The team's (or solo player's) placement in the match, 1 = won. */
  placement: number;
  teamKills: number;
  /** This player's own kills; null when the organizer only entered team totals (unknown for a team game). */
  playerKills: number | null;
  /** false = the match's per-player list was entered and this player wasn't in it (absent). */
  played: boolean;
}

export interface EntryRow {
  registrationId: string;
  tournamentId: string;
  slug: string;
  tournamentName: string;
  gameId: string;
  gameName: string;
  mode: string;
  tier: string;
  type: string;
  at: Date | null; // when it finished (or was due to start)
  /** Final placement, null while unranked. */
  placement: number | null;
  points: number | null;
  matches: MatchRow[];
}

export interface GameStats {
  gameId: string;
  gameName: string;
  mode: string;
  rating: number | null;
  tournaments: number;
  wins: number;
  podiums: number;
  bestPlacement: number | null;
  avgPlacement: number | null;
  matches: number;
  matchWins: number;
  avgMatchPlacement: number | null;
  kills: number;
  killsPerMatch: number | null;
  bestMatchKills: number | null;
}

export interface TierStats {
  tier: string;
  tournaments: number;
  wins: number;
  podiums: number;
  avgPlacement: number | null;
}

export interface Overall {
  tournaments: number;
  wins: number;
  podiums: number;
  matches: number;
  kills: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const avg = (xs: number[]) => (xs.length ? round1(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

const key = (e: { gameId: string; mode: string }) => `${e.gameId}:${e.mode}`;

/** Tournament-level numbers count only entries that have a final placement. */
function tournamentNumbers(entries: EntryRow[]) {
  const placed = entries.filter((e) => e.placement != null);
  return {
    tournaments: placed.length,
    wins: placed.filter((e) => e.placement === 1).length,
    podiums: placed.filter((e) => (e.placement as number) <= 3).length,
    bestPlacement: placed.length ? Math.min(...placed.map((e) => e.placement as number)) : null,
    avgPlacement: avg(placed.map((e) => e.placement as number)),
  };
}

export function gameStats(entries: EntryRow[], ratings: Map<string, number>): GameStats[] {
  const groups = new Map<string, EntryRow[]>();
  for (const e of entries) groups.set(key(e), [...(groups.get(key(e)) ?? []), e]);
  const out: GameStats[] = [];
  for (const [k, rows] of groups) {
    const played = rows.flatMap((e) => e.matches).filter((m) => m.played);
    const withKills = played.filter((m) => m.playerKills != null);
    const kills = withKills.reduce((a, m) => a + (m.playerKills as number), 0);
    out.push({
      gameId: rows[0].gameId,
      gameName: rows[0].gameName,
      mode: rows[0].mode,
      rating: ratings.get(k) ?? null,
      ...tournamentNumbers(rows),
      matches: played.length,
      matchWins: played.filter((m) => m.placement === 1).length,
      avgMatchPlacement: avg(played.map((m) => m.placement)),
      kills,
      killsPerMatch: withKills.length ? round1(kills / withKills.length) : null,
      bestMatchKills: withKills.length ? Math.max(...withKills.map((m) => m.playerKills as number)) : null,
    });
  }
  return out.sort((a, b) => b.tournaments - a.tournaments || a.gameName.localeCompare(b.gameName));
}

export function tierStats(entries: EntryRow[]): TierStats[] {
  const groups = new Map<string, EntryRow[]>();
  for (const e of entries) groups.set(e.tier, [...(groups.get(e.tier) ?? []), e]);
  const order = ["none", "D", "C", "B", "A", "S", "National"];
  return [...groups.entries()]
    .map(([tier, rows]) => {
      const t = tournamentNumbers(rows);
      return { tier, tournaments: t.tournaments, wins: t.wins, podiums: t.podiums, avgPlacement: t.avgPlacement };
    })
    .filter((t) => t.tournaments > 0)
    .sort((a, b) => order.indexOf(a.tier) - order.indexOf(b.tier));
}

export function overall(entries: EntryRow[]): Overall {
  const t = tournamentNumbers(entries);
  const played = entries.flatMap((e) => e.matches).filter((m) => m.played);
  return {
    tournaments: t.tournaments,
    wins: t.wins,
    podiums: t.podiums,
    matches: played.length,
    kills: played.reduce((a, m) => a + (m.playerKills ?? 0), 0),
  };
}

// ---------------- CSV ----------------

/**
 * One CSV cell. Quotes anything with a comma, quote or line break, and defuses spreadsheet formulas: a cell
 * that starts with = + - or @ is prefixed with an apostrophe so Excel/Sheets show it as text (tournament and
 * team names are typed by other people).
 */
export function csvCell(v: unknown): string {
  if (v == null) return "";
  let s = v instanceof Date ? v.toISOString() : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  // BOM so Excel opens UTF-8 names (Arabic, Urdu...) correctly.
  return "\uFEFF" + [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

export function matchesCsv(entries: EntryRow[]): string {
  const rows: unknown[][] = [];
  for (const e of [...entries].sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0))) {
    for (const m of e.matches) {
      rows.push([day(m.at ?? e.at), e.tournamentName, e.gameName, e.mode, e.tier, m.matchName ?? (m.matchNo != null ? `Match ${m.matchNo}` : ""), m.placement, m.teamKills, m.playerKills ?? "", m.played ? "yes" : "no"]);
    }
  }
  return toCsv(["Date", "Tournament", "Game", "Mode", "Tier", "Match", "Placement", "Team kills", "Your kills", "Played"], rows);
}

export function tournamentsCsv(entries: EntryRow[]): string {
  const rows = [...entries]
    .sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0))
    .map((e) => {
      const played = e.matches.filter((m) => m.played);
      const known = played.filter((m) => m.playerKills != null);
      return [day(e.at), e.tournamentName, e.gameName, e.mode, e.tier, e.type, e.placement ?? "", e.points ?? "", played.length, known.length ? known.reduce((a, m) => a + (m.playerKills as number), 0) : ""];
    });
  return toCsv(["Date", "Tournament", "Game", "Mode", "Tier", "Type", "Final placement", "Points", "Matches played", "Your kills"], rows);
}

export function summaryCsv(games: GameStats[]): string {
  return toCsv(
    ["Game", "Mode", "Rating", "Tournaments", "Wins", "Podiums", "Best placement", "Avg placement", "Matches", "Match wins", "Avg match placement", "Kills", "Kills per match", "Best match kills"],
    games.map((g) => [g.gameName, g.mode, g.rating ?? "", g.tournaments, g.wins, g.podiums, g.bestPlacement ?? "", g.avgPlacement ?? "", g.matches, g.matchWins, g.avgMatchPlacement ?? "", g.kills, g.killsPerMatch ?? "", g.bestMatchKills ?? ""])
  );
}

export type ExportKind = "matches" | "tournaments" | "summary";
export const EXPORT_KINDS: readonly ExportKind[] = ["matches", "tournaments", "summary"];
