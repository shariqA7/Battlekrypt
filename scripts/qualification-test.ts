// Pure checks for lib/qualification.ts (no database). Run: npx tsx scripts/qualification-test.ts
import {
  nextInLine, pickQualifiers,
  groupQualificationView, isEliminated, parseTieBreakOrder, parseTopPerGroup, PUBG_MOBILE_TIE_BREAK_ORDER,
  qualificationTargetStage,
} from "../lib/qualification";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };

// which stage the groups feed
const stages = [
  { id: "q", order: 1, restricted: false },
  { id: "qf", order: 2, restricted: true },
  { id: "sf", order: 3, restricted: true },
  { id: "f", order: 4, restricted: true },
];
ok("groups feed the first restricted stage after the opening stage", qualificationTargetStage(stages)?.id === "qf");
ok("the order of the list doesn't matter", qualificationTargetStage([...stages].reverse())?.id === "qf");
ok("no restricted stage after the groups: no target", qualificationTargetStage([{ order: 1, restricted: false }, { order: 2, restricted: false }]) === null);
ok("the opening stage is never the target, even if restricted", qualificationTargetStage([{ order: 1, restricted: true }]) === null);
ok("one stage only: no target", qualificationTargetStage([{ order: 1, restricted: false }]) === null);

// top N per group
ok("3 and 5 are valid", parseTopPerGroup(3) === 3 && parseTopPerGroup(5) === 5);
ok("null / empty means by hand", parseTopPerGroup(null) === null && parseTopPerGroup("") === null);
ok("0, -1, 2.5, 51 and text are refused", [0, -1, 2.5, 51, "3"].every((v) => parseTopPerGroup(v) === "bad"));

// tie-break order
ok("the PUBG Mobile order is accepted", parseTieBreakOrder(PUBG_MOBILE_TIE_BREAK_ORDER)?.join() === "wwcd,placement_points,kills,last_match_placement");
ok("a shorter order is accepted", parseTieBreakOrder(["kills"])?.join() === "kills");
ok("empty is accepted", parseTieBreakOrder([])?.length === 0);
ok("an unknown key is refused", parseTieBreakOrder(["wwcd", "luck"]) === null);
ok("a repeated key is refused", parseTieBreakOrder(["kills", "kills"]) === null);
ok("not a list is refused", parseTieBreakOrder("kills") === null && parseTieBreakOrder(null) === null);
ok("too many keys are refused", parseTieBreakOrder(["wwcd", "placement_points", "kills", "last_match_placement", "wwcd"]) === null);

// what a group shows publicly
ok("pending, top 3, nobody through: 3 placeholders", (() => { const v = groupQualificationView({ finalized: false, qualified: 0, slots: 3 }); return v.status === "pending" && v.placeholders === 3; })());
ok("pending, top 3, one advanced by hand: 2 placeholders left", groupQualificationView({ finalized: false, qualified: 1, slots: 3 }).placeholders === 2);
ok("pending with no slot count: no placeholders", groupQualificationView({ finalized: false, qualified: 0, slots: null }).placeholders === 0);
ok("never negative", groupQualificationView({ finalized: false, qualified: 5, slots: 3 }).placeholders === 0);
ok("finalized: qualified, no placeholders", (() => { const v = groupQualificationView({ finalized: true, qualified: 3, slots: 5 }); return v.status === "qualified" && v.placeholders === 0; })());
ok("finalized with fewer teams than places shows only who went through", groupQualificationView({ finalized: true, qualified: 2, slots: 3 }).placeholders === 0);

// eliminated is derived
ok("not eliminated while the group is open", !isEliminated({ groupFinalized: false, hasTargetStage: true, teamQualified: false }));
ok("eliminated: group closed, next stage exists, not through", isEliminated({ groupFinalized: true, hasTargetStage: true, teamQualified: false }));
ok("a qualified team is not eliminated", !isEliminated({ groupFinalized: true, hasTargetStage: true, teamQualified: true }));
ok("no next stage: nobody is eliminated", !isEliminated({ groupFinalized: true, hasTargetStage: false, teamQualified: false }));

// the top N of a group, and ties across the cut line
const T = (...spec: [string, number, number][]) => spec.map(([registrationId, rank, played]) => ({ registrationId, rank, played }));
ok("top 3 of a clear table", pickQualifiers(T(["a", 1, 4], ["b", 2, 4], ["c", 3, 4], ["d", 4, 4], ["e", 5, 4]), 3).qualified.join() === "a,b,c");
ok("clear cut: nothing tied", pickQualifiers(T(["a", 1, 4], ["b", 2, 4], ["c", 3, 4], ["d", 4, 4]), 3).tied.length === 0);
{
  const p = pickQualifiers(T(["a", 1, 4], ["b", 2, 4], ["c", 3, 4], ["d", 3, 4], ["e", 5, 4]), 3);
  ok("c and d level across the cut: a, b go through, c/d are tied for 1 place", p.qualified.join() === "a,b" && p.tied.join() === "c,d" && p.slots === 1);
}
{
  const p = pickQualifiers(T(["a", 1, 4], ["b", 1, 4], ["c", 1, 4], ["d", 1, 4]), 2);
  ok("everyone level: nobody is sure, 2 of 4 to choose", p.qualified.length === 0 && p.tied.length === 4 && p.slots === 2);
}
ok("a tie that does not cross the cut is fine", pickQualifiers(T(["a", 1, 4], ["b", 1, 4], ["c", 3, 4], ["d", 4, 4]), 2).tied.length === 0);
ok("fewer teams than places: all go through", pickQualifiers(T(["a", 1, 4], ["b", 2, 4]), 3).qualified.join() === "a,b");
ok("a team that played no match never qualifies", pickQualifiers(T(["a", 1, 4], ["b", 2, 0], ["c", 3, 4]), 3).qualified.join() === "a,c");
ok("promote next: the best team not yet through", nextInLine(T(["a", 1, 4], ["b", 2, 4], ["c", 3, 4], ["d", 4, 4]), new Set(["a", "b", "c"])).join() === "d");
ok("promote next: skips a disqualified/advanced team", nextInLine(T(["a", 1, 4], ["b", 2, 4], ["c", 3, 4], ["d", 4, 4]), new Set(["a", "c"])).join() === "b");
ok("promote next: level teams are all offered", nextInLine(T(["a", 1, 4], ["b", 2, 4], ["c", 2, 4]), new Set(["a"])).join() === "b,c");
ok("promote next: nobody left", nextInLine(T(["a", 1, 4]), new Set(["a"])).length === 0);

if (fails) { console.log(`\n${fails} FAILED`); process.exit(1); }
console.log("\nAll qualification checks passed.");
