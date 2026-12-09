// Per-player kills and the top-fraggers list (pure: no database).

export const FRAGGERS_TOP = 5;
export const MAX_KILLS_PER_PLAYER = 99;

export const FRAGGERS_VISIBILITY = ["hidden", "after_group", "after_event"] as const;
export type FraggersVisibility = (typeof FRAGGERS_VISIBILITY)[number];

export const FRAGGERS_LABELS: Record<FraggersVisibility, string> = {
  hidden: "Don't show it",
  after_group: "After each group's results are closed",
  after_event: "After the tournament or session ends",
};

export function parseFraggersVisibility(v: unknown): FraggersVisibility | null {
  return typeof v === "string" && (FRAGGERS_VISIBILITY as readonly string[]).includes(v) ? (v as FraggersVisibility) : null;
}

/**
 * Whether the list may be public yet. `after_group`: a group's list appears when its results are closed (a
 * tournament without groups waits for the end instead). `after_event`: once the tournament or session is
 * completed, as one list for everyone.
 */
export function fraggersVisible(
  mode: FraggersVisibility,
  ctx: { eventCompleted: boolean; hasGroups: boolean; groupClosed?: boolean }
): boolean {
  if (mode === "hidden") return false;
  if (mode === "after_event") return ctx.eventCompleted;
  return ctx.hasGroups ? ctx.groupClosed === true : ctx.eventCompleted;
}

/** One player's kills in one match, for a player who joined it. */
export interface PlayerKillRow {
  playerId: string;
  registrationId: string;
  matchRoomId: string;
  kills: number;
}

export interface Fragger {
  rank: number;
  playerId: string;
  registrationId: string;
  kills: number;
  matches: number;
  bestMatch: number;
}

/**
 * Players ranked by total kills. Ties go to the most kills in a single match, then to fewer matches played
 * (the same kills in fewer games), then to the name order given by `order`. Equal on all three share a rank.
 */
export function buildFraggers(rows: readonly PlayerKillRow[], order: (playerId: string) => string = (id) => id, top = FRAGGERS_TOP): Fragger[] {
  const byPlayer = new Map<string, Fragger>();
  for (const r of rows) {
    const f = byPlayer.get(r.playerId) ?? { rank: 0, playerId: r.playerId, registrationId: r.registrationId, kills: 0, matches: 0, bestMatch: 0 };
    f.kills += r.kills;
    f.matches += 1;
    f.bestMatch = Math.max(f.bestMatch, r.kills);
    byPlayer.set(r.playerId, f);
  }
  const sorted = [...byPlayer.values()].sort(
    (a, b) =>
      b.kills - a.kills || b.bestMatch - a.bestMatch || a.matches - b.matches ||
      (order(a.playerId) < order(b.playerId) ? -1 : order(a.playerId) > order(b.playerId) ? 1 : 0),
  );
  const same = (a: Fragger, b: Fragger) => a.kills === b.kills && a.bestMatch === b.bestMatch && a.matches === b.matches;
  sorted.forEach((f, i) => {
    f.rank = i > 0 && same(sorted[i - 1], f) ? sorted[i - 1].rank : i + 1;
  });
  // A tie at the last place keeps everyone level with it, so the list can be longer than `top`.
  const cut = sorted[top - 1];
  return cut ? sorted.filter((f) => f.rank <= cut.rank) : sorted;
}

export interface PlayerKillInput {
  playerId: unknown;
  kills: unknown;
}

/**
 * Checks one team's per-player kills for a match: players belong to the team, no player twice, kills are
 * whole numbers from 0 to 99. Returns a message, or null when fine.
 */
export function validatePlayerKills(players: readonly PlayerKillInput[], teamPlayerIds: ReadonlySet<string>): string | null {
  const seen = new Set<string>();
  for (const p of players) {
    if (typeof p.playerId !== "string" || !teamPlayerIds.has(p.playerId)) return "A player in these results isn't part of that team.";
    if (seen.has(p.playerId)) return "A player is listed twice.";
    seen.add(p.playerId);
    if (typeof p.kills !== "number" || !Number.isInteger(p.kills) || p.kills < 0 || p.kills > MAX_KILLS_PER_PLAYER) {
      return `Kills must be a whole number from 0 to ${MAX_KILLS_PER_PLAYER}.`;
    }
  }
  return null;
}

/** A team's kills in a match when its players' kills were entered: their sum. */
export const sumKills = (players: readonly { kills: number }[]) => players.reduce((n, p) => n + p.kills, 0);

export const IGN_MAX = 40;

/** The in-game name as entered: spaces tidied, 1 to 40 characters; empty means none. */
export function cleanInGameName(v: unknown): string | null | "bad" {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") return "bad";
  const t = v.trim().replace(/\s+/g, " ");
  if (t === "") return null;
  return t.length <= IGN_MAX ? t : "bad";
}

/** What an in-game name looks like with the decoration stripped, to spot the same name typed two ways. */
export function ignKey(name: string): string {
  return name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** In-game names that two players share (ignoring case, spaces and symbols): they'd be impossible to tell apart in a result. */
export function duplicateIgns(entries: readonly { playerId: string; inGameName: string | null }[]): string[] {
  const owners = new Map<string, Set<string>>();
  const label = new Map<string, string>();
  for (const e of entries) {
    if (!e.inGameName) continue;
    const key = ignKey(e.inGameName);
    if (!key) continue;
    owners.set(key, (owners.get(key) ?? new Set()).add(e.playerId));
    if (!label.has(key)) label.set(key, e.inGameName);
  }
  return [...owners].filter(([, ids]) => ids.size > 1).map(([key]) => label.get(key)!);
}
