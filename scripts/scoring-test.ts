// Pure checks for battle-royale scoring and standings.
import { SCORING_PRESETS, buildStandings, ordinal, parseScoring, placementPoints, scoreRow, scoringPresetFor, validateMatchRows, type MatchResultRow, type Scoring } from "../lib/scoring";

let fails = 0;
const ok = (n: string, c: boolean) => { console.log(`${c ? "PASS" : "FAIL"} ${n}`); if (!c) fails++; };

// ---- the official tables
const pm = SCORING_PRESETS["PUBG Mobile"].scoring;
ok("PUBG Mobile: 10, 6, 5, 4, 3, 2, 1, 1 then 0, 1 per kill", pm.placement.join() === "10,6,5,4,3,2,1,1" && pm.killPoints === 1);
ok("PUBG: Battlegrounds uses the same table", SCORING_PRESETS["PUBG: Battlegrounds"].scoring.placement.join() === "10,6,5,4,3,2,1,1");
ok("Free Fire: 12, 9, 8, 7, 6, 5, 4, 3, 2, 1", SCORING_PRESETS["Free Fire"].scoring.placement.join() === "12,9,8,7,6,5,4,3,2,1" && SCORING_PRESETS["Free Fire"].scoring.killPoints === 1);
ok("Apex: 12, 9, 7, 5, 4, 3, 3, 2, 2, 2, 1x5", SCORING_PRESETS["Apex Legends"].scoring.placement.join() === "12,9,7,5,4,3,3,2,2,2,1,1,1,1,1");
ok("every preset round-trips through the parser", Object.values(SCORING_PRESETS).every((p) => { const r = parseScoring(p.scoring); return r.ok && r.value.placement.join() === p.scoring.placement.join(); }));
ok("a game that isn't listed has no preset", scoringPresetFor("Valorant") === null && scoringPresetFor("PUBG Mobile") !== null);

// ---- points for a placement and a match
ok("1st = 10, 8th = 1, 9th = 0, 25th = 0", placementPoints(pm, 1) === 10 && placementPoints(pm, 8) === 1 && placementPoints(pm, 9) === 0 && placementPoints(pm, 25) === 0);
ok("nonsense placements score 0", placementPoints(pm, 0) === 0 && placementPoints(pm, -1) === 0 && placementPoints(pm, 1.5) === 0);
const m = scoreRow(pm, { placement: 2, kills: 9 });
ok("2nd with 9 kills = 6 + 9 = 15", m.placementPoints === 6 && m.killPoints === 9 && m.total === 15);
ok("2 points per kill", scoreRow({ placement: [10], killPoints: 2 }, { placement: 1, kills: 5 }).total === 20);
ok("0 kills = placement points only", scoreRow(pm, { placement: 1, kills: 0 }).total === 10);
ok("a negative kill count can't lower the score", scoreRow(pm, { placement: 1, kills: -3 }).total === 10);

// ---- parsing a points table
const good = (i: unknown) => { const r = parseScoring(i); return r.ok ? r.value : null; };
const bad = (i: unknown) => { const r = parseScoring(i); return r.ok ? null : r.message; };
ok("strings from a form are accepted", good({ placement: ["15", "12", "10"], killPoints: "1" })?.placement.join() === "15,12,10");
ok("trailing zeros are dropped", good({ placement: [10, 6, 0, 0], killPoints: 1 })?.placement.join() === "10,6");
ok("a single place is fine, even 0", good({ placement: [0], killPoints: 1 })?.placement.join() === "0");
ok("an empty table is refused", bad({ placement: [], killPoints: 1 }) !== null && bad({ killPoints: 1 }) !== null && bad(null) !== null && bad("x") !== null);
ok("a negative / fractional / text place is refused, naming the place", (bad({ placement: [10, -1], killPoints: 1 }) ?? "").includes("place 2") && bad({ placement: [10, 1.5], killPoints: 1 }) !== null && bad({ placement: [10, "x"], killPoints: 1 }) !== null);
ok("bad kill points refused", bad({ placement: [10], killPoints: -1 }) !== null && bad({ placement: [10], killPoints: "" }) !== null && bad({ placement: [10], killPoints: 1.5 }) !== null);
ok("too many places refused", bad({ placement: Array.from({ length: 101 }, () => 1), killPoints: 1 }) !== null);
ok("1000 points is the most", good({ placement: [1000], killPoints: 1000 }) !== null && bad({ placement: [1001], killPoints: 1 }) !== null);

// ---- validating a match's rows
const row = (registrationId: string, placement: unknown, kills: unknown = 0) => ({ registrationId, placement, kills });
ok("valid rows pass", validateMatchRows([row("a", 1, 5), row("b", 2, 0), row("c", 3, 12)], 25) === null);
ok("the same placement twice is refused, naming it", (validateMatchRows([row("a", 3), row("b", 3)], 25) ?? "").includes("placement 3"));
ok("the same team twice is refused", validateMatchRows([row("a", 1), row("a", 2)], 25) !== null);
ok("a placement beyond the room's teams is refused", (validateMatchRows([row("a", 26)], 25) ?? "").includes("25 teams"));
ok("placement 0, negative, fractional, text or missing is refused", [0, -1, 1.5, "x", null, undefined].every((p) => validateMatchRows([row("a", p)], 25) !== null));
ok("kills: negative, fractional, 100 refused; 99 fine", validateMatchRows([row("a", 1, -1)], 25) !== null && validateMatchRows([row("a", 1, 1.5)], 25) !== null && validateMatchRows([row("a", 1, 100)], 25) !== null && validateMatchRows([row("a", 1, 99)], 25) === null);
ok("no rows is fine (nothing to save)", validateMatchRows([], 25) === null);
ok("a room of 1 team accepts placement 1", validateMatchRows([row("a", 1)], 1) === null);

// ---- standings across matches (a small PUBG room)
const S: Scoring = pm;
const r = (registrationId: string, matchNumber: number, placement: number, kills: number): MatchResultRow => ({ registrationId, matchNumber, placement, kills });
const results: MatchResultRow[] = [
  r("A", 1, 1, 5), r("B", 1, 2, 9), r("C", 1, 3, 0), r("D", 1, 4, 2),
  r("A", 2, 3, 2), r("B", 2, 1, 4), r("C", 2, 2, 3), r("D", 2, 4, 1),
];
const st = buildStandings(S, ["A", "B", "C", "D"], results);
// A: 10+5 + 5+2 = 22 ; B: 6+9 + 10+4 = 29 ; C: 5+0 + 6+3 = 14 ; D: 4+2 + 4+1 = 11
ok("totals: B 29, A 22, C 14, D 11 in that order", st.map((x) => `${x.registrationId}${x.totalPoints}`).join() === "B29,A22,C14,D11");
ok("ranks 1..4", st.map((x) => x.rank).join() === "1,2,3,4");
ok("placement / kill split and wins", (() => { const a = st.find((x) => x.registrationId === "A")!; return a.placementPoints === 15 && a.killPoints === 7 && a.kills === 7 && a.wins === 1 && a.played === 2; })());
ok("per-match cells carry the match points", st.find((x) => x.registrationId === "B")!.matches[2]!.total === 14 && st.find((x) => x.registrationId === "B")!.matches[1]!.placementPoints === 6);
ok("a team with no results still appears, with 0", buildStandings(S, ["A", "Z"], results).find((x) => x.registrationId === "Z")!.totalPoints === 0);
ok("a result for a team that isn't in the table is ignored", buildStandings(S, ["A"], results).length === 1);
ok("no results at all: everyone on 0, in the stable order, ranked together", (() => { const e = buildStandings(S, ["b", "a"], []); return e.map((x) => x.registrationId).join() === "a,b" && e.every((x) => x.rank === 1); })());

// ---- tie-breaks
{
  const T = (table: number[], kill: number, ids: string[], rs: MatchResultRow[]) => buildStandings({ placement: table, killPoints: kill }, ids, rs);
  // A 10 (a win) vs B 6 + 4 kills = 10: same total, A has the win
  const t = T([10, 6, 5], 1, ["A", "B"], [r("A", 1, 1, 0), r("B", 1, 2, 4)]);
  ok("equal points: the team with the win ranks first", t[0].registrationId === "A" && t[0].rank === 1 && t[1].rank === 2);
  // A 6 + 4 = 10, B 0 + 10 = 10, no wins: A has more placement points
  const t3 = T([6, 6, 0], 1, ["A", "B"], [r("A", 1, 2, 4), r("B", 1, 3, 10)]);
  ok("equal points and wins: more placement points ranks first", t3[0].registrationId === "A" && t3[0].rank === 1 && t3[1].rank === 2);
  // A 4 + 6 = 10, B 4 + 6 = 10, equal placement points; kills equal too -> the better finish in the LAST match decides
  const t6 = T([4, 4, 4], 1, ["A", "B"], [r("A", 1, 2, 6), r("B", 1, 3, 6)]);
  ok("equal on everything else: the better finish in the last match ranks first", t6[0].registrationId === "A" && t6[1].rank === 2);
  // Equal in every way is only possible when neither played the last match: A and B each played a different earlier
  // match with the same placement and kills; only C played match 3.
  const t7 = T([5, 5, 5], 1, ["A", "B", "C"], [r("A", 1, 2, 3), r("B", 2, 2, 3), r("C", 3, 1, 0)]);
  const ab = t7.filter((x) => x.registrationId !== "C");
  ok("fully equal teams share a rank", ab[0].rank === ab[1].rank);
  ok("…and are still listed in the stable order", ab.map((x) => x.registrationId).join() === "A,B");
  // competition ranking: A first, B and C tied, D after them -> 1, 2, 2, 4
  const t8 = T([10, 6, 6, 4], 1, ["A", "B", "C", "D"], [r("A", 1, 1, 0), r("B", 1, 2, 0), r("C", 1, 3, 0), r("D", 1, 4, 0), r("A", 2, 1, 0)]);
  ok("a tie takes the next rank down: 1, 2, 2, 4", t8.map((x) => `${x.registrationId}${x.rank}`).join() === "A1,B2,C2,D4");
  ok("the order key breaks a display tie (names, not ids)", T([5], 0, ["x", "y"], []).length === 2 && buildStandings({ placement: [5], killPoints: 0 }, ["x", "y"], [], (id) => (id === "x" ? "Zed" : "Alpha"))[0].registrationId === "y");
}
// ---- a tournament's own tie-break order
{
  const rs = [r("A", 1, 2, 6), r("B", 1, 3, 6)]; // equal points, equal kills; A finished better in the last match
  const tbl = { placement: [4, 4, 4], killPoints: 1 };
  ok("default order: last-match finish splits A and B", buildStandings(tbl, ["A", "B"], rs).map((x) => x.registrationId).join() === "A,B");
  ok("an order with no keys: they stay level and share a rank", buildStandings(tbl, ["A", "B"], rs, (id) => id, []).every((x) => x.rank === 1));
  const k = [r("A", 1, 2, 0), r("B", 1, 3, 4)]; // A 6, B 4+... table [6,6,0] kill 1: A 6, B 0+4
  const t2 = { placement: [6, 6, 0], killPoints: 1 };
  ok("kills first: B (4) is not above A on total, A leads on points anyway", buildStandings(t2, ["A", "B"], k, (id) => id, ["kills"])[0].registrationId === "A");
  // equal totals 10: A has more placement points, B has more kills
  const eq = [r("A", 1, 2, 4), r("B", 1, 3, 10)];
  ok("placement points first: A", buildStandings(t2, ["A", "B"], eq, (id) => id, ["placement_points", "kills"])[0].registrationId === "A");
  ok("kills first: B", buildStandings(t2, ["A", "B"], eq, (id) => id, ["kills", "placement_points"])[0].registrationId === "B");
  ok("unknown keys are ignored", buildStandings(t2, ["A", "B"], eq, (id) => id, ["luck", "kills"])[0].registrationId === "B");
}
ok("ordinals", [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal).join() === "1st,2nd,3rd,4th,11th,12th,13th,21st,22nd,23rd,101st,111th");
console.log(fails ? `\n${fails} FAILED` : "\nAll passed");
process.exit(fails ? 1 : 0);
