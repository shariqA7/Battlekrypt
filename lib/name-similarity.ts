// "Is this name too close to another one?" for club and organization names. Pure, so it is easy to test.
// It catches what the exact check (lib/org-name.ts) misses: a plural or a missing letter, a swapped word
// order, a lookalike digit (Fa1con) and a name with a word added or dropped (Falcon Esports PK).
import { orgNameKey } from "@/lib/org-name";

const LOOKALIKE: Record<string, string> = { "0": "o", "1": "l", "3": "e", "4": "a", "5": "s", "7": "t" };
export const SIMILARITY_THRESHOLD = 0.85;

/** Same cleaning as orgNameKey, but @ and $ count as letters and lookalike digits become letters. */
function fold(name: string): string {
  return orgNameKey(name.replace(/@/g, "a").replace(/\$/g, "s")).replace(/[0-9]/g, (d) => LOOKALIKE[d] ?? d);
}
const lettersOf = (key: string) => key.replace(/[0-9]/g, "");
const words = (name: string) => name.toLowerCase().normalize("NFKD").split(/[^a-z0-9]+/).filter(Boolean).sort().join(" ");

export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

export function isSimilarName(a: string, b: string): boolean {
  const ra = orgNameKey(a), rb = orgNameKey(b);
  if (!ra || !rb) return false;
  if (ra === rb) return true;
  // Only the numbers differ ("Alpha 1" and "Alpha 2"): different squads, not a copy.
  if (lettersOf(ra) && lettersOf(ra) === lettersOf(rb)) return false;

  const fa = fold(a), fb = fold(b);
  if (fa === fb) return true;
  if (words(a).includes(" ") && words(a) === words(b)) return true; // "Team Falcon" / "Falcon Team"
  const [short, long] = fa.length <= fb.length ? [fa, fb] : [fb, fa];
  if (short.length >= 4 && long === short + "s") return true; // plural
  if (short.length >= 6 && long.includes(short) && short.length / long.length >= 0.7) return true; // a word added or dropped
  if (short.length < 6) return false; // very short names: only exact matches count
  return 1 - editDistance(fa, fb) / long.length >= SIMILARITY_THRESHOLD;
}
