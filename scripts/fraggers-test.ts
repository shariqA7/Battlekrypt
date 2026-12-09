// Pure checks for lib/fraggers.ts (no database). Run: npx tsx scripts/fraggers-test.ts
import {
  buildFraggers, cleanInGameName, duplicateIgns, fraggersVisible, ignKey, parseFraggersVisibility, sumKills, validatePlayerKills,
  type PlayerKillRow,
} from "../lib/fraggers";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };
const k = (playerId: string, matchRoomId: string, kills: number, registrationId = "T-" + playerId[0]): PlayerKillRow => ({ playerId, registrationId, matchRoomId, kills });

// totals and order
const rows = [
  k("a1", "m1", 5), k("a1", "m2", 4), // 9
  k("b1", "m1", 9),                    // 9, one match
  k("c1", "m1", 3), k("c1", "m2", 3), k("c1", "m3", 3), // 9, three matches
  k("d1", "m1", 7),                    // 7
  k("e1", "m1", 2), k("f1", "m2", 1), k("g1", "m2", 0),
];
const top = buildFraggers(rows, (id) => id);
ok("totals add up across matches", top.find((f) => f.playerId === "a1")?.kills === 9);
ok("ties on kills: best single match first, then fewer matches", top.slice(0, 3).map((f) => f.playerId).join() === "b1,a1,c1");
ok("everyone is ranked by kills first", top[3].playerId === "d1" && top[3].kills === 7);
ok("matches played and best match are counted", (() => { const f = top.find((x) => x.playerId === "c1")!; return f.matches === 3 && f.bestMatch === 3; })());
ok("top 5 means five here (no tie at the cut)", top.length === 5);
ok("a player with 0 kills who joined still counts a match", buildFraggers([k("z", "m1", 0)], (id) => id)[0].matches === 1);

// ties at the cut keep everyone level with the last place
const tied = buildFraggers([k("p1", "m1", 10), k("p2", "m1", 8), k("p3", "m1", 6), k("p4", "m1", 4), k("p5", "m1", 2), k("p6", "m1", 2)], (id) => id);
ok("level with 5th: the list grows to six", tied.length === 6 && tied[4].rank === 5 && tied[5].rank === 5);
ok("equal on everything share a rank", tied[4].rank === tied[5].rank);
ok("nothing entered: empty list", buildFraggers([], (id) => id).length === 0);
ok("a smaller top works", buildFraggers(rows, (id) => id, 2).length === 2);

// when it may be shown
ok("hidden is never shown", !fraggersVisible("hidden", { eventCompleted: true, hasGroups: true, groupClosed: true }));
ok("after the event: not before it ends", !fraggersVisible("after_event", { eventCompleted: false, hasGroups: true, groupClosed: true }));
ok("after the event: once completed", fraggersVisible("after_event", { eventCompleted: true, hasGroups: false }));
ok("after each group: only once that group is closed", fraggersVisible("after_group", { eventCompleted: false, hasGroups: true, groupClosed: true }) && !fraggersVisible("after_group", { eventCompleted: false, hasGroups: true, groupClosed: false }));
ok("after each group with no groups: waits for the end", !fraggersVisible("after_group", { eventCompleted: false, hasGroups: false }) && fraggersVisible("after_group", { eventCompleted: true, hasGroups: false }));
ok("the setting parses and refuses anything else", parseFraggersVisibility("after_group") === "after_group" && parseFraggersVisibility("live") === null && parseFraggersVisibility(3) === null);

// per-player kills of a team
const team = new Set(["p1", "p2", "p3", "p4"]);
ok("valid kills", validatePlayerKills([{ playerId: "p1", kills: 2 }, { playerId: "p2", kills: 0 }], team) === null);
ok("a stranger is refused", validatePlayerKills([{ playerId: "x", kills: 1 }], team) !== null);
ok("a player twice is refused", validatePlayerKills([{ playerId: "p1", kills: 1 }, { playerId: "p1", kills: 2 }], team) !== null);
ok("negative, fractional and 100 kills are refused", [-1, 1.5, 100, "3"].every((v) => validatePlayerKills([{ playerId: "p1", kills: v }], team) !== null));
ok("a team of two players is fine (partial squad)", validatePlayerKills([{ playerId: "p1", kills: 1 }, { playerId: "p2", kills: 4 }], team) === null);
ok("team kills are the players' sum", sumKills([{ kills: 2 }, { kills: 0 }, { kills: 4 }, { kills: 5 }]) === 11);
ok("nobody joined: zero", sumKills([]) === 0);

// in-game names
ok("names are tidied", cleanInGameName("  PG   \\ DIVINE  ") === "PG \\ DIVINE");
ok("empty means none", cleanInGameName("   ") === null && cleanInGameName(null) === null);
ok("41 characters are refused, non-text too", cleanInGameName("x".repeat(41)) === "bad" && cleanInGameName(5) === "bad");
ok("symbols and spacing don't hide a duplicate", ignKey("N O Y O") === ignKey("noyo") && ignKey("PG \\ Mailo") === ignKey("pg mailo"));
ok("two players with the same name are spotted", duplicateIgns([{ playerId: "a", inGameName: "NOYO" }, { playerId: "b", inGameName: "N O Y O" }]).length === 1);
ok("the same player twice is not a clash", duplicateIgns([{ playerId: "a", inGameName: "NOYO" }, { playerId: "a", inGameName: "noyo" }]).length === 0);
ok("different names are fine", duplicateIgns([{ playerId: "a", inGameName: "NOYO" }, { playerId: "b", inGameName: "NEXAR" }]).length === 0);
ok("names that are only symbols are ignored", duplicateIgns([{ playerId: "a", inGameName: "★★" }, { playerId: "b", inGameName: "☆☆" }]).length === 0);

if (fails) { console.log(`\n${fails} FAILED`); process.exit(1); }
console.log("\nAll fragger checks passed.");
