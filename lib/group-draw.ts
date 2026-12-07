// Splitting entries into groups (pure: no database). The draw is seeded, so the same entries and the
// same seed always give the same groups: the organizer can show the result was not hand-picked.

/** FNV-1a: a string -> a 32-bit number. */
function hashSeed(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: a small seeded random number generator (0 <= n < 1). */
function rng(seed: string) {
  let a = hashSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const out = [...items];
  const next = rng(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface DrawGroup {
  id: string;
  /** seats the draw may fill (capacity minus seats already held by entries that aren't being drawn) */
  capacity: number;
}

export interface DrawResult {
  /** entry id -> group id */
  assignments: Map<string, string>;
  /** entries that found no seat (only when the groups are too small) */
  overflow: string[];
  /** how many went to each group */
  sizes: Map<string, number>;
}

/**
 * Shuffles the entries and deals them out one at a time to the group with the fewest teams so far
 * (ties go to the earlier group). Groups end up within one team of each other, and never above their
 * capacity: 44 teams into 4 groups of 12 gives 11 each, not 12 + 12 + 12 + 8.
 */
export function drawIntoGroups(entryIds: readonly string[], groups: readonly DrawGroup[], seed: string): DrawResult {
  const order = seededShuffle([...entryIds].sort(), seed); // sorted first: the query order can't change the draw
  const sizes = new Map(groups.map((g) => [g.id, 0]));
  const assignments = new Map<string, string>();
  const overflow: string[] = [];
  for (const entry of order) {
    let best: DrawGroup | null = null;
    for (const g of groups) {
      const n = sizes.get(g.id)!;
      if (n >= g.capacity) continue;
      if (!best || n < sizes.get(best.id)!) best = g;
    }
    if (!best) {
      overflow.push(entry);
      continue;
    }
    assignments.set(entry, best.id);
    sizes.set(best.id, sizes.get(best.id)! + 1);
  }
  return { assignments, overflow, sizes };
}

/** "Group A", "Group B" ... "Group Z", then "Group 27" and on. */
export function groupName(index: number): string {
  return index < 26 ? `Group ${String.fromCharCode(65 + index)}` : `Group ${index + 1}`;
}

export const MAX_GROUPS = 64;
export const MAX_GROUP_SIZE = 1000;

/** Checks the numbers for NEW groups: how many, and how many teams each can hold. */
export function groupPlanError(entries: number, groupCount: unknown, capacity: unknown): string | null {
  if (!Number.isInteger(groupCount) || (groupCount as number) < 1) return "Choose how many groups to make.";
  if ((groupCount as number) > MAX_GROUPS) return `At most ${MAX_GROUPS} groups.`;
  if (!Number.isInteger(capacity) || (capacity as number) < 1) return "Choose how many teams each group holds.";
  if ((capacity as number) > MAX_GROUP_SIZE) return `A group can hold at most ${MAX_GROUP_SIZE} teams.`;
  const seats = (groupCount as number) * (capacity as number);
  if (seats < entries) return `${groupCount} groups of ${capacity} hold ${seats} teams, but ${entries} are in the draw.`;
  return null;
}

/** A drawn event hides each team's group from players until the organizer announces it. */
export function groupsHiddenFromPlayers(t: { groupDrawnAt: Date | null; groupsPublishedAt: Date | null }): boolean {
  return t.groupDrawnAt !== null && t.groupsPublishedAt === null;
}
