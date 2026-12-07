// Pure checks for lib/group-draw.ts (no database). Run: npx tsx scripts/group-draw-test.ts
import { drawIntoGroups, groupName, groupPlanError, groupsHiddenFromPlayers, seededShuffle } from "../lib/group-draw";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };

const teams = (n: number) => Array.from({ length: n }, (_, i) => `team-${String(i + 1).padStart(2, "0")}`);
const four = (cap: number) => ["A", "B", "C", "D"].map((id) => ({ id, capacity: cap }));
const counts = (r: ReturnType<typeof drawIntoGroups>) => [...r.sizes.values()];

// 48 teams, 4 groups of 12
const r48 = drawIntoGroups(teams(48), four(12), "seed-1");
ok("48 teams: everyone gets a group", r48.assignments.size === 48 && r48.overflow.length === 0);
ok("48 teams: 12 in each group", counts(r48).every((n) => n === 12));
ok("nobody is drawn twice", new Set(r48.assignments.keys()).size === 48);

// uneven numbers stay balanced
const r44 = drawIntoGroups(teams(44), four(12), "seed-1");
ok("44 teams: 11 in each group, not 12/12/12/8", counts(r44).every((n) => n === 11));
const r50 = drawIntoGroups(teams(50), four(13), "seed-1");
ok("50 teams: groups differ by at most one", Math.max(...counts(r50)) - Math.min(...counts(r50)) <= 1 && r50.overflow.length === 0);

// capacity is never exceeded
const tight = drawIntoGroups(teams(10), [{ id: "A", capacity: 3 }, { id: "B", capacity: 3 }], "s");
ok("too few seats: the extras are reported, groups stay within capacity", tight.assignments.size === 6 && tight.overflow.length === 4 && counts(tight).every((n) => n === 3));
const reserved = drawIntoGroups(teams(5), [{ id: "A", capacity: 1 }, { id: "B", capacity: 4 }], "s");
ok("a group with fewer free seats gets fewer teams", counts(reserved).join() === "1,4");

// reproducible
const again = drawIntoGroups(teams(48), four(12), "seed-1");
ok("same entries and seed: same groups", [...r48.assignments].join() === [...again.assignments].join());
ok("a different seed: different groups", [...r48.assignments].join() !== [...drawIntoGroups(teams(48), four(12), "seed-2").assignments].join());
ok("the order the entries arrive in doesn't change the draw",
  [...drawIntoGroups([...teams(48)].reverse(), four(12), "seed-1").assignments].sort().join() === [...r48.assignments].sort().join());

// it's a real shuffle, not a sequential fill
const firstGroup = teams(48).filter((t) => r48.assignments.get(t) === "A");
ok("group A isn't simply teams 1-12", firstGroup.join() !== teams(12).join());
ok("shuffle keeps every item", seededShuffle([1, 2, 3, 4, 5], "x").sort().join() === "1,2,3,4,5");
ok("nothing to draw is fine", drawIntoGroups([], four(12), "s").assignments.size === 0);

// naming
ok("group names", groupName(0) === "Group A" && groupName(3) === "Group D" && groupName(25) === "Group Z" && groupName(26) === "Group 27");

// the numbers for new groups
ok("4 groups of 12 for 48 teams is fine", groupPlanError(48, 4, 12) === null);
ok("3 groups of 12 for 48 teams is refused", groupPlanError(48, 3, 12) !== null);
ok("0 groups is refused", groupPlanError(10, 0, 12) !== null);
ok("2.5 groups is refused", groupPlanError(10, 2.5, 12) !== null);
ok("capacity 0 is refused", groupPlanError(10, 2, 0) !== null);
ok("65 groups is refused", groupPlanError(10, 65, 12) !== null);
ok("non-numbers are refused", groupPlanError(10, "4", "12") !== null);

// hiding groups until the announcement
const d = new Date("2026-12-06T10:00:00Z");
ok("no draw yet: nothing hidden (older events behave as before)", !groupsHiddenFromPlayers({ groupDrawnAt: null, groupsPublishedAt: null }));
ok("drawn but not announced: hidden", groupsHiddenFromPlayers({ groupDrawnAt: d, groupsPublishedAt: null }));
ok("announced: visible", !groupsHiddenFromPlayers({ groupDrawnAt: d, groupsPublishedAt: d }));

if (fails) { console.log(`\n${fails} FAILED`); process.exit(1); }
console.log("\nAll group-draw checks passed.");
