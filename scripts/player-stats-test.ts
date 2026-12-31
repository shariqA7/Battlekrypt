// Pure checks for lib/player-stats.ts (no database). Run: npx tsx scripts/player-stats-test.ts
import { csvCell, toCsv, gameStats, tierStats, overall, matchesCsv, type EntryRow, type MatchRow } from "../lib/player-stats";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };

const m = (placement: number, teamKills: number, playerKills: number | null, played = true): MatchRow => ({ matchNo: 1, matchName: null, at: new Date("2026-12-01"), placement, teamKills, playerKills, played });
const e = (o: Partial<EntryRow>): EntryRow => ({
  registrationId: "r", tournamentId: "t", slug: "s", tournamentName: "Cup", gameId: "g1", gameName: "PUBG Mobile", mode: "squad", tier: "B", type: "tournament",
  at: new Date("2026-12-02"), placement: 1, points: 10, matches: [], ...o,
});

// ---- CSV
ok("plain text is left alone", csvCell("Falcon") === "Falcon");
ok("commas and quotes are quoted", csvCell('A, "B"') === '"A, ""B"""');
ok("line breaks are quoted", csvCell("a\nb") === '"a\nb"');
ok("a formula is defused", csvCell("=HYPERLINK(\"x\")").startsWith("\"'=") || csvCell("=1+1") === "'=1+1");
ok("+ - @ are defused too", csvCell("+1") === "'+1" && csvCell("-2") === "'-2" && csvCell("@a") === "'@a");
ok("numbers (even negative) are not touched", csvCell(-5) === "-5" && csvCell(0) === "0");
ok("null and undefined are empty", csvCell(null) === "" && csvCell(undefined) === "");
ok("Arabic and Urdu names survive", csvCell("فريق") === "فريق");
const csv = toCsv(["A", "B"], [["x", 1]]);
ok("CSV starts with a BOM and ends with a newline", csv.startsWith("\uFEFF") && csv.endsWith("\r\n") && csv.includes("A,B\r\nx,1"));

// ---- stats
const entries = [
  e({ tournamentId: "t1", placement: 1, matches: [m(1, 8, 3), m(4, 2, null)] }),
  e({ tournamentId: "t2", placement: 3, tier: "A", matches: [m(2, 5, 2), m(9, 0, 0, false)] }),
  e({ tournamentId: "t3", placement: 7, tier: "A", matches: [] }),
  e({ tournamentId: "t4", placement: null, matches: [m(1, 4, 4)] }), // not ranked yet
  e({ tournamentId: "t5", gameId: "g2", gameName: "Chess", mode: "solo", placement: 2, matches: [m(1, 0, 0)] }),
];
const ratings = new Map([["g1:squad", 1180], ["g2:solo", 990]]);
const games = gameStats(entries, ratings);
const pubg = games.find((g) => g.gameId === "g1")!;
ok("one row per game and mode", games.length === 2);
ok("only ranked tournaments count as played", pubg.tournaments === 3);
ok("wins and podiums", pubg.wins === 1 && pubg.podiums === 2);
ok("best and average placement", pubg.bestPlacement === 1 && pubg.avgPlacement === 3.7);
ok("matches played skip absent ones", pubg.matches === 4);
ok("match wins", pubg.matchWins === 2);
ok("kills use only known player kills", pubg.kills === 3 + 2 + 4);
ok("kills per match ignore unknown matches", pubg.killsPerMatch === 3);
ok("best match kills", pubg.bestMatchKills === 4);
ok("rating comes from the rating map", pubg.rating === 1180 && games.find((g) => g.gameId === "g2")!.rating === 990);
ok("no kills known gives null, not zero", gameStats([e({ matches: [m(1, 5, null)] })], new Map())[0].killsPerMatch === null);

const tiers = tierStats(entries);
ok("tiers are ordered and ignore unranked", tiers.map((t) => t.tier).join() === "B,A" && tiers[0].tournaments === 2 && tiers[1].tournaments === 2);
const all = overall(entries);
ok("overall totals", all.tournaments === 4 && all.wins === 1 && all.podiums === 3);
ok("matches CSV lists every match with 'no' for absent", matchesCsv(entries).split("\r\n").filter(Boolean).length === 1 + 6 && matchesCsv(entries).includes(",no\r\n"));
ok("hostile tournament names are defused in exports", matchesCsv([e({ tournamentName: "=cmd()", matches: [m(1, 1, 1)] })]).includes("'=cmd()"));

console.log(fails === 0 ? "\nAll checks passed." : `\n${fails} check(s) failed.`);
process.exit(fails === 0 ? 0 : 1);
