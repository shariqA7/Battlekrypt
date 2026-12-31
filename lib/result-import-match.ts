// Result-screenshot import: reading the model's answer and matching it to the match's teams (pure: no
// database, no model call).
//
// The model returns one line per player: `rank,name,kills` (compact on purpose: output tokens are the
// expensive part). Rows with the same rank are one team. Several screenshots of one match (a scrolled
// list) are merged, then each rank block is matched to a registered team by the names of its players,
// using the in-game names saved on the entries (TeamMember.inGameName / Registration.inGameName) and the
// names the organizer matched by hand before (ImportAlias). Everything is a PROPOSAL for the review
// screen: nothing here writes results.
import { ignKey, MAX_KILLS_PER_PLAYER } from "@/lib/fraggers";

// ---- what the model returned -----------------------------------------------------------------------

export interface ReadRow {
  rank: number | null; // the team's printed rank; null when the model couldn't read it
  name: string; // the player's name as printed
  kills: number | null; // eliminations; null when unreadable
  // Set by matchWithOverrides: the row's stable key (see rowKey), so the review screen can send edits for it.
  key?: string;
}

const LINE = /^\s*(\d{1,3}|\?)\s*[,;\t]\s*(.+?)\s*[,;\t]\s*(\d{1,3}|\?)\s*$/u;

/**
 * Reads the model's text: one `rank,name,kills` per line. Tolerates code fences and blank lines; a name may
 * itself contain commas, bars or spaces (only the first and last fields are numbers). `?` means unreadable.
 * Lines that don't fit are returned in `skipped` so the screen can say so instead of dropping them silently.
 */
export function parseModelText(text: string): { rows: ReadRow[]; skipped: string[] } {
  const rows: ReadRow[] = [];
  const skipped: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("```")) continue;
    const m = LINE.exec(line);
    if (!m) { skipped.push(line); continue; }
    const rank = m[1] === "?" ? null : Number(m[1]);
    const kills = m[3] === "?" ? null : Number(m[3]);
    rows.push({ rank: rank !== null && rank >= 1 ? rank : null, name: m[2].trim(), kills });
  }
  return { rows, skipped };
}

/** A row with no rank belongs to the team above it on the same screenshot (the model may print a rank once). */
export function carryRanks(rows: readonly ReadRow[]): ReadRow[] {
  let last: number | null = null;
  return rows.map((r) => {
    if (r.rank !== null) { last = r.rank; return { ...r }; }
    return { ...r, rank: last };
  });
}

// ---- names -----------------------------------------------------------------------------------------

// Separators players put between a team tag and their name: | \ / ヽ 丨 > and so on.
const TAG_SPLIT = /[|\\/\u4e28\u30fd\u2502\uff5c>»:]+/u;

/** The forms of a name worth comparing: with decoration stripped, and without a leading team tag. */
export function nameKeys(name: string): string[] {
  const keys = new Set<string>();
  const full = ignKey(name);
  if (full) keys.add(full);
  const parts = name.split(TAG_SPLIT).map(ignKey).filter(Boolean);
  if (parts.length > 1) {
    const last = parts[parts.length - 1];
    if (last.length >= 3) keys.add(last);
  }
  return [...keys];
}

function levenshtein(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 0 to 1: how alike two already-normalised names are. A name inside the other (4+ characters) counts as 0.9. */
export function keySimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = Array.from(a);
  const B = Array.from(b);
  let s = 1 - levenshtein(A, B) / Math.max(A.length, B.length);
  const [short, long] = A.length <= B.length ? [a, b] : [b, a];
  if (Array.from(short).length >= 4 && long.includes(short)) s = Math.max(s, 0.9);
  return s;
}

/** How alike two player names are, ignoring case, symbols, spaces and a team tag. */
export function nameSimilarity(a: string, b: string): number {
  const ka = nameKeys(a);
  const kb = nameKeys(b);
  let best = 0;
  for (const x of ka) for (const y of kb) best = Math.max(best, keySimilarity(x, y));
  return best;
}

// ---- merging screenshots ---------------------------------------------------------------------------

export interface KillsConflict {
  rank: number | null;
  name: string;
  kills: [number, number]; // what the first and the later screenshot said (the first is kept)
}

const SAME_PLAYER = 0.85;

/**
 * Joins the rows of several screenshots of one match. A scrolled list overlaps, so the same player can be
 * read twice: rows with the same rank and a very similar name are one player. The first reading is kept;
 * if kills differ the difference is reported, never silently chosen.
 */
export function mergeScreens(screens: readonly (readonly ReadRow[])[]): { rows: ReadRow[]; conflicts: KillsConflict[] } {
  const merged: ReadRow[] = [];
  const conflicts: KillsConflict[] = [];
  for (const screen of screens) {
    for (const row of carryRanks(screen)) {
      const same = merged.find((m) => m.rank === row.rank && nameSimilarity(m.name, row.name) >= SAME_PLAYER);
      if (!same) { merged.push({ ...row }); continue; }
      if (same.kills === null && row.kills !== null) same.kills = row.kills;
      else if (same.kills !== null && row.kills !== null && same.kills !== row.kills) {
        conflicts.push({ rank: row.rank, name: same.name, kills: [same.kills, row.kills] });
      }
    }
  }
  return { rows: merged, conflicts };
}

// ---- matching to the registered teams --------------------------------------------------------------

export interface RosterPlayer {
  playerId: string;
  ign: string | null; // the in-game name saved on the entry; null = none saved
}

export interface RosterTeam {
  registrationId: string;
  name: string;
  players: RosterPlayer[];
}

/** Names matched by hand before, keyed by ignKey(name): ignKey -> playerId. */
export type AliasMap = ReadonlyMap<string, string>;

export const PLAYER_MIN = 0.72; // a name this alike counts as the same player
const TEAM_MIN = 0.3; // below this a block is left unmatched
const TEAM_CONFIDENT = 0.7; // at or above this (and clear of the runner-up) a block needs no second look
const TEAM_MARGIN = 0.15;

export interface MatchedRow {
  key: string; // see rowKey: what the review screen sends back when the organizer edits this row
  read: ReadRow;
  playerId: string | null; // null = no player matched; the review screen lets the organizer pick
  score: number; // 0 to 1
}

export interface MatchedBlock {
  rank: number | null;
  rows: MatchedRow[];
  registrationId: string | null;
  teamName: string | null;
  confidence: number; // 0 to 1, how sure the team match is
  // matched: sure. review: a likely team, but check it. unmatched: no team found.
  status: "matched" | "review" | "unmatched";
  // The best teams for this block, best first (for a "pick another team" list). Includes the chosen one.
  candidates: { registrationId: string; teamName: string; confidence: number }[];
}

interface Pair { row: number; player: number; score: number }

function scoreRowPlayer(row: ReadRow, p: RosterPlayer, aliases: AliasMap): number {
  if (aliases.get(ignKey(row.name)) === p.playerId) return 1;
  return p.ign ? nameSimilarity(row.name, p.ign) : 0;
}

/** Pairs rows with players one-to-one, best scores first, ignoring pairs below PLAYER_MIN. */
function pairUp(rows: readonly ReadRow[], players: readonly RosterPlayer[], aliases: AliasMap): Pair[] {
  const all: Pair[] = [];
  rows.forEach((r, i) => players.forEach((p, j) => {
    const score = scoreRowPlayer(r, p, aliases);
    if (score >= PLAYER_MIN) all.push({ row: i, player: j, score });
  }));
  all.sort((a, b) => b.score - a.score);
  const usedRow = new Set<number>();
  const usedPlayer = new Set<number>();
  const out: Pair[] = [];
  for (const p of all) {
    if (usedRow.has(p.row) || usedPlayer.has(p.player)) continue;
    usedRow.add(p.row); usedPlayer.add(p.player); out.push(p);
  }
  return out;
}

function teamConfidence(rows: readonly ReadRow[], team: RosterTeam, aliases: AliasMap): number {
  if (rows.length === 0 || team.players.length === 0) return 0;
  const pairs = pairUp(rows, team.players, aliases);
  const sum = pairs.reduce((n, p) => n + p.score, 0);
  // One matching name out of four is weak evidence: it takes two to be fully trusted (one if the block
  // has a single row, as in a solo game).
  const evidence = Math.min(1, pairs.length / Math.min(2, rows.length));
  return (sum / rows.length) * evidence;
}

/**
 * Groups rows into one block per rank and matches each block to a team. Each team is used at most once
 * (best matches claim their team first). Blocks keep their rank order; rows keep the order they were read in.
 */
export function matchBlocks(rows: readonly ReadRow[], teams: readonly RosterTeam[], aliases: AliasMap = new Map()): MatchedBlock[] {
  // 1. blocks by rank
  const byRank = new Map<number | null, ReadRow[]>();
  for (const r of rows) byRank.set(r.rank, [...(byRank.get(r.rank) ?? []), r]);
  const ranks = [...byRank.keys()].sort((a, b) => (a === null ? 1 : b === null ? -1 : a - b));

  // 2. confidence of every block against every team
  const grid = ranks.map((rank) => {
    const blockRows = byRank.get(rank)!;
    return teams.map((t) => ({ team: t, confidence: teamConfidence(blockRows, t, aliases) }));
  });

  // 3. best matches claim their team first
  const taken = new Set<string>();
  const chosen = new Map<number, { team: RosterTeam; confidence: number }>();
  const order = grid
    .flatMap((cells, b) => cells.map((c) => ({ b, ...c })))
    .filter((c) => c.confidence >= TEAM_MIN)
    .sort((x, y) => y.confidence - x.confidence);
  for (const c of order) {
    if (chosen.has(c.b) || taken.has(c.team.registrationId)) continue;
    chosen.set(c.b, { team: c.team, confidence: c.confidence });
    taken.add(c.team.registrationId);
  }

  // 4. build the blocks
  return ranks.map((rank, b): MatchedBlock => {
    const blockRows = byRank.get(rank)!;
    const pick = chosen.get(b) ?? null;
    const ranked = [...grid[b]].sort((x, y) => y.confidence - x.confidence);
    const candidates = ranked.filter((c) => c.confidence > 0).slice(0, 3)
      .map((c) => ({ registrationId: c.team.registrationId, teamName: c.team.name, confidence: round2(c.confidence) }));
    if (!pick) {
      return { rank, rows: blockRows.map((read) => ({ key: read.key ?? rowKey(read), read, playerId: null, score: 0 })), registrationId: null, teamName: null, confidence: 0, status: "unmatched", candidates };
    }
    const pairs = pairUp(blockRows, pick.team.players, aliases);
    const matchedRows: MatchedRow[] = blockRows.map((read, i) => {
      const p = pairs.find((x) => x.row === i);
      return { key: read.key ?? rowKey(read), read, playerId: p ? pick.team.players[p.player].playerId : null, score: p ? round2(p.score) : 0 };
    });
    const runnerUp = ranked.find((c) => c.team.registrationId !== pick.team.registrationId)?.confidence ?? 0;
    const sure = pick.confidence >= TEAM_CONFIDENT && pick.confidence - runnerUp >= TEAM_MARGIN;
    return {
      rank, rows: matchedRows, registrationId: pick.team.registrationId, teamName: pick.team.name,
      confidence: round2(pick.confidence), status: sure ? "matched" : "review", candidates,
    };
  });
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// ---- the organizer's corrections -------------------------------------------------------------------

/**
 * What the organizer changed on the review screen. Kept apart from the model's rows (and applied on top of
 * them every time) so adding another screenshot later never loses a correction.
 */
export interface RowEdit { rank?: number; kills?: number; remove?: boolean }
export interface Overrides {
  rows: Record<string, RowEdit>; // by rowKey of the row as the model read it
  teams: Record<string, string | null>; // by rank (after row edits, "?" = no rank): a registrationId, or null = "no team"
  players: Record<string, string | null>; // by rowKey: a playerId, or null = "no player"
}

export const EMPTY_OVERRIDES: Overrides = { rows: {}, teams: {}, players: {} };

/** A row's identity across re-reads: its rank and its name with decoration stripped. */
export function rowKey(r: Pick<ReadRow, "rank" | "name">): string {
  return `${r.rank ?? "?"}|${ignKey(r.name) || r.name.trim().toLowerCase()}`;
}

const MAX_OVERRIDE_ENTRIES = 400;
const MAX_KEY_LENGTH = 160;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const safeKey = (k: string) => k.length > 0 && k.length <= MAX_KEY_LENGTH;

/** Reads stored or posted overrides, keeping only well-formed entries (never trusts the shape). */
export function parseOverrides(raw: unknown): Overrides {
  const out: Overrides = { rows: {}, teams: {}, players: {} };
  if (!isObj(raw)) return out;
  if (isObj(raw.rows)) {
    for (const [k, v] of Object.entries(raw.rows).slice(0, MAX_OVERRIDE_ENTRIES)) {
      if (!safeKey(k) || !isObj(v)) continue;
      const e: RowEdit = {};
      if (Number.isInteger(v.rank) && (v.rank as number) >= 1 && (v.rank as number) <= 999) e.rank = v.rank as number;
      if (Number.isInteger(v.kills) && (v.kills as number) >= 0 && (v.kills as number) <= MAX_KILLS_PER_PLAYER) e.kills = v.kills as number;
      if (v.remove === true) e.remove = true;
      if (Object.keys(e).length > 0) out.rows[k] = e;
    }
  }
  for (const field of ["teams", "players"] as const) {
    const src = raw[field];
    if (!isObj(src)) continue;
    for (const [k, v] of Object.entries(src).slice(0, MAX_OVERRIDE_ENTRIES)) {
      if (!safeKey(k)) continue;
      if (v === null || (typeof v === "string" && v.length > 0 && v.length <= 80)) out[field][k] = v;
    }
  }
  return out;
}

/**
 * Applies one edit from the screen. In a patch: a row entry of null removes that row's edits; a team or
 * player entry of "auto" goes back to the automatic choice, null means "none", an id picks it.
 */
export function applyOverridesPatch(current: Overrides, patch: unknown): Overrides {
  const next: Overrides = { rows: { ...current.rows }, teams: { ...current.teams }, players: { ...current.players } };
  if (!isObj(patch)) return next;
  if (isObj(patch.rows)) {
    for (const [k, v] of Object.entries(patch.rows)) {
      if (!safeKey(k)) continue;
      if (v === null) { delete next.rows[k]; continue; }
      const one = parseOverrides({ rows: { [k]: { ...next.rows[k], ...(isObj(v) ? v : {}) } } }).rows[k];
      if (one) next.rows[k] = one; else delete next.rows[k];
    }
  }
  for (const field of ["teams", "players"] as const) {
    const src = patch[field];
    if (!isObj(src)) continue;
    for (const [k, v] of Object.entries(src)) {
      if (!safeKey(k)) continue;
      if (v === "auto") { delete next[field][k]; continue; }
      const one = parseOverrides({ [field]: { [k]: v } })[field];
      if (k in one) next[field][k] = one[k];
    }
  }
  return parseOverrides(next);
}

/**
 * matchBlocks with the organizer's corrections on top: removed rows go, changed ranks and kills apply, a team
 * they picked by hand is theirs (and is not offered to any other block), and a player they picked is that
 * row's player (taken from another row of the block if it had been given there).
 */
export function matchWithOverrides(
  rows: readonly ReadRow[],
  teams: readonly RosterTeam[],
  aliases: AliasMap,
  ov: Overrides,
): MatchedBlock[] {
  const edited: ReadRow[] = [];
  for (const r of rows) {
    const key = rowKey(r);
    const e = ov.rows[key];
    if (e?.remove) continue;
    edited.push({ rank: e?.rank ?? r.rank, name: r.name, kills: e?.kills ?? r.kills, key });
  }

  // blocks whose team the organizer chose
  const rankKey = (rank: number | null) => String(rank ?? "?");
  const forcedRanks = new Map<string, RosterTeam | null>();
  for (const rank of new Set(edited.map((r) => r.rank))) {
    const k = rankKey(rank);
    if (!(k in ov.teams)) continue;
    const id = ov.teams[k];
    const team = id === null ? null : teams.find((t) => t.registrationId === id);
    if (id === null || team) forcedRanks.set(k, team ?? null);
  }
  const forcedTeamIds = new Set([...forcedRanks.values()].filter((t): t is RosterTeam => !!t).map((t) => t.registrationId));

  const auto = matchBlocks(
    edited.filter((r) => !forcedRanks.has(rankKey(r.rank))),
    teams.filter((t) => !forcedTeamIds.has(t.registrationId)),
    aliases,
  );

  const forced: MatchedBlock[] = [...forcedRanks].map(([k, team]) => {
    const rank = k === "?" ? null : Number(k);
    const blockRows = edited.filter((r) => r.rank === rank);
    if (!team) {
      return { rank, rows: blockRows.map((read) => ({ key: read.key!, read, playerId: null, score: 0 })), registrationId: null, teamName: null, confidence: 0, status: "unmatched" as const, candidates: [] };
    }
    const pairs = pairUp(blockRows, team.players, aliases);
    return {
      rank,
      rows: blockRows.map((read, i) => {
        const p = pairs.find((x) => x.row === i);
        return { key: read.key!, read, playerId: p ? team.players[p.player].playerId : null, score: p ? round2(p.score) : 0 };
      }),
      registrationId: team.registrationId, teamName: team.name, confidence: 1, status: "matched" as const, candidates: [],
    };
  });

  const blocks = [...auto, ...forced].sort((a, b) => (a.rank === null ? 1 : b.rank === null ? -1 : a.rank - b.rank));

  // players the organizer chose
  for (const b of blocks) {
    for (const row of b.rows) {
      if (!(row.key in ov.players)) continue;
      const chosen = ov.players[row.key];
      row.playerId = chosen;
      row.score = chosen ? 1 : 0;
      if (chosen) for (const other of b.rows) if (other !== row && other.playerId === chosen) { other.playerId = null; other.score = 0; }
    }
  }
  return blocks;
}

// ---- turning the review table into results ---------------------------------------------------------

export interface ProposedResult { registrationId: string; placement: number; kills: number }
export interface ProposedPlayerKills { registrationId: string; playerId: string; kills: number }

/**
 * What would be written for the match: each matched team's placement (its rank) and kills (the sum of its
 * rows, including rows whose player wasn't matched: those kills still belong to the team). `problems` lists
 * what the organizer must fix first; when it is not empty nothing should be applied.
 */
export function toResultRows(blocks: readonly MatchedBlock[], teamCount: number): {
  results: ProposedResult[]; playerKills: ProposedPlayerKills[]; problems: string[];
} {
  const results: ProposedResult[] = [];
  const playerKills: ProposedPlayerKills[] = [];
  const problems: string[] = [];
  const seenRank = new Set<number>();
  for (const b of blocks) {
    const label = b.rank === null ? "A team with no rank" : `Rank ${b.rank}`;
    if (b.registrationId === null) { problems.push(`${label}: no team matched.`); continue; }
    if (b.rank === null) { problems.push(`${label} (${b.teamName}): the rank couldn't be read.`); continue; }
    if (b.rank > Math.max(teamCount, 1)) { problems.push(`${label} (${b.teamName}): more than the ${teamCount} teams in this match.`); continue; }
    if (seenRank.has(b.rank)) { problems.push(`${label} appears twice.`); continue; }
    seenRank.add(b.rank);
    let total = 0;
    let unreadable = false;
    for (const r of b.rows) {
      if (r.read.kills === null) { unreadable = true; continue; }
      if (r.read.kills > MAX_KILLS_PER_PLAYER) { problems.push(`${label} (${b.teamName}): ${r.read.name} has ${r.read.kills} kills, which is too many.`); unreadable = true; continue; }
      total += r.read.kills;
      if (r.playerId) playerKills.push({ registrationId: b.registrationId, playerId: r.playerId, kills: r.read.kills });
    }
    if (unreadable) { problems.push(`${label} (${b.teamName}): some kills couldn't be read.`); continue; }
    results.push({ registrationId: b.registrationId, placement: b.rank, kills: total });
  }
  return { results, playerKills, problems };
}
