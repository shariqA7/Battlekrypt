// Pure checks for the result-screenshot import (no database): the scan allowance (lib/import-quota.ts), the
// plan setting (lib/plan-limits.ts) and reading + matching the model's answer (lib/result-import-match.ts).
// The sample names come from real PUBG Mobile results screenshots (a phone one and a tablet one).
// Run: npx tsx scripts/result-import-test.ts
import {
  computeBalance, nextResetAt, nextSource, splitBatch, usageMonth, SCANS_PER_MATCH_HINT,
} from "../lib/import-quota";
import { LIMIT_KEYS, parseLimits, validateLimitsInput } from "../lib/plan-limits";
import { LIMIT_LABELS } from "../lib/plan-limit-labels";
import { describeLimits } from "../lib/plan-copy";
import { PAYMENT_KINDS } from "../lib/payment-kinds";
import { ignKey } from "../lib/fraggers";
import {
  EMPTY_OVERRIDES, applyOverridesPatch, carryRanks, matchBlocks, matchWithOverrides, mergeScreens, nameSimilarity,
  parseModelText, parseOverrides, rowKey, toResultRows,
  type ReadRow, type RosterTeam,
} from "../lib/result-import-match";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };

// ---- the scan allowance -----------------------------------------------------------------------------
ok("month key is UTC, not local", usageMonth(new Date("2026-12-31T23:59:59Z")) === "2026-12" && usageMonth(new Date("2027-01-01T00:00:00Z")) === "2027-01");
ok("scans come back on the first of next month (UTC)", nextResetAt(new Date("2026-12-14T10:00:00Z")).toISOString() === "2027-01-01T00:00:00.000Z");
ok("the reset after December rolls the year", nextResetAt(new Date("2026-12-31T23:59:59Z")).getUTCFullYear() === 2027);
{
  const b = computeBalance({ planLimit: 1000, planUsed: 400, packScans: 250 });
  ok("balance: plan left, pack left and total", b.planLeft === 600 && b.packLeft === 250 && b.totalLeft === 850);
  ok(`balance: about N matches uses ${SCANS_PER_MATCH_HINT} screenshots per match`, b.matchesLeft === Math.floor(850 / SCANS_PER_MATCH_HINT));
  ok("plan scans are spent before pack scans", nextSource(b) === "plan");
  const empty = computeBalance({ planLimit: 1000, planUsed: 1000, packScans: 3 });
  ok("plan used up: the next scan comes from the pack", nextSource(empty) === "pack" && empty.planLeft === 0);
  ok("both empty: no source", nextSource(computeBalance({ planLimit: 1000, planUsed: 1000, packScans: 0 })) === null);
  ok("used above the limit (plan lowered mid-month) never goes negative", computeBalance({ planLimit: 1000, planUsed: 3000, packScans: 0 }).planLeft === 0);
  ok("a plan with no import has 0 scans but bought scans still work", (() => { const f = computeBalance({ planLimit: 0, planUsed: 0, packScans: 1000 }); return f.planLeft === 0 && f.totalLeft === 1000 && nextSource(f) === "pack"; })());
  ok("bad numbers count as 0", computeBalance({ planLimit: NaN, planUsed: -5, packScans: -1 }).totalLeft === 0);
}
ok("a batch over the balance reads the first part and holds the rest", (() => { const s = splitBatch(6, 4); return s.allowed === 4 && s.blocked === 2; })());
ok("a batch within the balance is read whole", (() => { const s = splitBatch(3, 10); return s.allowed === 3 && s.blocked === 0; })());
ok("nothing left: the whole batch is held", (() => { const s = splitBatch(5, 0); return s.allowed === 0 && s.blocked === 5; })());

// ---- the plan setting -------------------------------------------------------------------------------
ok("the key exists and is a finite count (never unlimited)", LIMIT_KEYS.organizer.maxImportScansPerMonth === "count");
ok("the admin form has a label for it", LIMIT_LABELS.maxImportScansPerMonth?.kind === "count");
const scansOf = (raw: unknown, paid: boolean) => (parseLimits("organizer", raw, paid) as unknown as { maxImportScansPerMonth: number }).maxImportScansPerMonth;
ok("a free row without the key falls back to 0 scans", scansOf({}, false) === 0);
ok("a paid row without the key falls back to 1,000, not more", scansOf({}, true) === 1000);
ok("an admin-set value is read as is", scansOf({ maxImportScansPerMonth: 3000 }, true) === 3000);
ok("null is not accepted (it would mean unlimited): falls back", scansOf({ maxImportScansPerMonth: null }, true) === 1000);
ok("a bad value (-1) falls back to the default", scansOf({ maxImportScansPerMonth: -1 }, false) === 0);
{
  const full = parseLimits("organizer", {}, true) as unknown as Record<string, unknown>;
  ok("the admin edit accepts 10,000", validateLimitsInput("organizer", { ...full, maxImportScansPerMonth: 10000 }).ok);
  ok("the admin edit rejects 2.5 scans", !validateLimitsInput("organizer", { ...full, maxImportScansPerMonth: 2.5 }).ok);
  ok("the admin edit rejects empty (unlimited)", !validateLimitsInput("organizer", { ...full, maxImportScansPerMonth: null }).ok);
}
ok("the plans page lists the scans of a plan that has them", describeLimits("organizer", parseLimits("organizer", { maxImportScansPerMonth: 3000 }, true) as never).some((l) => l.includes("3,000 result screenshots")));
ok("a plan with 0 scans doesn't mention import", !describeLimits("organizer", parseLimits("organizer", {}, false) as never).some((l) => /screenshot/i.test(l)));
ok("scan packs can be recorded as a payment kind", PAYMENT_KINDS.some((k) => k.value === "scan_pack"));

// ---- reading the model's answer ---------------------------------------------------------------------
{
  const text = "```\n1,SHE | HER,0\n1,PG ヽ DIVINE★,2\n2,E9xSHADOW,3\n?,Stray Name,1\n3,Last, First,?\nthis is not a row\n```";
  const { rows, skipped } = parseModelText(text);
  ok("rows are read, fences ignored", rows.length === 5 && rows[0].name === "SHE | HER" && rows[1].kills === 2);
  ok("a name with a comma keeps it (only first and last fields are numbers)", rows[4].name === "Last, First" && rows[4].kills === null);
  ok("? means unreadable (null), not zero", rows[3].rank === null && rows[4].kills === null);
  ok("a line that isn't a row is reported, not dropped silently", skipped.length === 1 && skipped[0] === "this is not a row");
  ok("a rank of 0 is not a rank", parseModelText("0,Foo,1").rows[0].rank === null);
  const c = carryRanks([{ rank: 16, name: "a", kills: 0 }, { rank: null, name: "b", kills: 0 }, { rank: 17, name: "c", kills: 0 }, { rank: null, name: "d", kills: 0 }]);
  ok("a row without a rank joins the team above it", c[1].rank === 16 && c[3].rank === 17);
  ok("a first row without a rank stays unranked", carryRanks([{ rank: null, name: "x", kills: 1 }])[0].rank === null);
}

// ---- names ------------------------------------------------------------------------------------------
ok("case, spaces and symbols don't matter", nameSimilarity("PG ヽ DIVINE★", "pg ヽ divine") === 1);
ok("a team tag in front still matches the bare name", nameSimilarity("PG ヽ Mojojojo", "Mojojojo") >= 0.9);
ok("one misread letter still matches", nameSimilarity("FAISALexe", "FAISALexc") >= 0.72);
ok("different names don't match", nameSimilarity("ZEESHAN", "SHAHZAD") < 0.72);
ok("the same player under a different team tag still matches", nameSimilarity("CH | SARDAR", "ETH | SARDAR") === 1);
ok("a short name is not matched by 'contains'", nameSimilarity("AK", "SHAKIL") < 0.72);
ok("Arabic names compare like any other", nameSimilarity("سلمان", "سلمان") === 1);

// ---- matching the phone screenshot to five teams -----------------------------------------------------
const P = (playerId: string, ign: string | null) => ({ playerId, ign });
const roster: RosterTeam[] = [
  { registrationId: "R-alpha", name: "Alpha", players: [P("a1", "SHE | HER"), P("a2", "DIVINE"), P("a3", "Mojojojo"), P("a4", "Mailo")] },
  { registrationId: "R-bravo", name: "Bravo", players: [P("b1", "E9xSHADOW"), P("b2", "ETH | HABiBi"), P("b3", "iMxHASSANxYT"), P("b4", "CH | SARDAR")] },
  { registrationId: "R-char", name: "Charlie", players: [P("c1", "LONELY SAGGYY"), P("c2", "I"), P("c3", "SHAHZAD"), P("c4", "ZEESHAN")] },
  { registrationId: "R-delta", name: "Delta", players: [P("d1", "MUSAB"), P("d2", "FAISALexe"), P("d3", "NEXAR"), P("d4", "NOYO")] },
  { registrationId: "R-echo", name: "Echo", players: [P("e1", "Nx Raees"), P("e2", "nX Shadow"), P("e3", "AK I KiNG"), P("e4", "سلمان")] },
  { registrationId: "R-idle", name: "Not in this screenshot", players: [P("z1", "GHOST ONE"), P("z2", "GHOST TWO")] },
];
const phone = parseModelText([
  "1,SHE | HER,0", "1,PG ヽ DIVINE★,2", "1,PG ヽ Mojojojo,0", "1,PG ヽ Mailo,1",
  "2,E9xSHADOW,3", "2,ETH | HABiBi,2", "2,iMxHASSANxYT,3", "2,CH | SARDAR,1",
  "16,LONELY 々 SAGGYY,0", "16,I,2", "16,SHAHZAD,0", "16,ZEESHAN,0",
  "17,MUSAB,1", "17,FAISALexe,0", "17,· NEXAR,0", "17,N O Y O,0",
  "18,ᴾNx♬ Raees,0", "18,nX Shadow,0", "18,AK I KiNG,0", "18,سلمان,0",
].join("\n")).rows;
{
  const blocks = matchBlocks(phone, roster);
  ok("five ranks make five blocks, in rank order", blocks.map((b) => b.rank).join() === "1,2,16,17,18");
  ok("every block finds its own team", blocks.map((b) => b.registrationId).join() === "R-alpha,R-bravo,R-char,R-delta,R-echo");
  ok("all five are confident", blocks.every((b) => b.status === "matched"));
  ok("tagged names match the bare saved names (PG ヽ DIVINE★ is DIVINE)", blocks[0].rows[1].playerId === "a2");
  ok("every row finds its player", blocks.every((b) => b.rows.every((r) => r.playerId !== null)));
  const r = toResultRows(blocks, 18);
  ok("no problems to fix", r.problems.length === 0);
  ok("placements are the printed ranks", r.results.map((x) => x.placement).join() === "1,2,16,17,18");
  ok("team kills are the sum of the players' kills", r.results.map((x) => x.kills).join() === "3,9,2,1,0");
  ok("per-player kills are kept (20 players)", r.playerKills.length === 20 && r.playerKills.find((p) => p.playerId === "a2")?.kills === 2);
}
{
  // a name nobody could match: the team is still found by the others, and the kills still count for the team
  const rows = phone.map((r) => (r.name === "I" ? { ...r, name: "l" } : r));
  const b = matchBlocks(rows, roster)[2];
  ok("one unreadable name: the team is still found", b.registrationId === "R-char" && b.status === "matched");
  const lone = b.rows.find((r) => r.read.name === "l")!;
  ok("that row has no player yet (the organizer picks one)", lone.playerId === null);
  const res = toResultRows(matchBlocks(rows, roster), 18);
  ok("its kills still count for the team", res.results.find((x) => x.registrationId === "R-char")?.kills === 2);
  ok("but its player gets no per-player row until chosen", res.playerKills.filter((p) => p.registrationId === "R-char").length === 3);
}
{
  // an alias the organizer taught before
  const rows: ReadRow[] = [
    { rank: 7, name: "MJ", kills: 4 }, { rank: 7, name: "PG ヽ DIVINE★", kills: 1 }, { rank: 7, name: "Mailo", kills: 0 }, { rank: 7, name: "SHE | HER", kills: 0 },
  ];
  const without = matchBlocks(rows, roster)[0];
  ok("without the alias that row stays unmatched", without.rows[0].playerId === null);
  const aliases = new Map([[ignKey("MJ"), "a3"]]);
  const withAlias = matchBlocks(rows, roster, aliases)[0];
  ok("with the alias it is that player", withAlias.rows[0].playerId === "a3" && withAlias.rows[0].score === 1);
}
{
  // two blocks that both look like Alpha: the better one claims it, the other is not forced onto it
  const rows: ReadRow[] = [
    { rank: 3, name: "SHE | HER", kills: 0 }, { rank: 3, name: "DIVINE", kills: 0 }, { rank: 3, name: "Mojojojo", kills: 0 }, { rank: 3, name: "Mailo", kills: 0 },
    { rank: 5, name: "SHE | HER", kills: 1 }, { rank: 5, name: "DIVINE", kills: 0 }, { rank: 5, name: "Randomguy", kills: 0 },
  ];
  const blocks = matchBlocks(rows, roster);
  ok("the team is used once", blocks.filter((b) => b.registrationId === "R-alpha").length === 1);
  ok("the better match gets it", blocks.find((b) => b.rank === 3)!.registrationId === "R-alpha");
  ok("the weaker one is left for the organizer", blocks.find((b) => b.rank === 5)!.status === "unmatched");
  ok("the weaker one still offers the likely team to pick from", blocks.find((b) => b.rank === 5)!.candidates[0]?.registrationId === "R-alpha");
}
{
  // two teams that share a tag and look alike: not sure, so it must be checked
  const twin: RosterTeam[] = [
    { registrationId: "T1", name: "Twin 1", players: [P("p1", "PG DIVINE"), P("p2", "PG ALPHA"), P("p3", "PG BRAVO"), P("p4", "PG CHARLIE")] },
    { registrationId: "T2", name: "Twin 2", players: [P("q1", "PG DIVINE"), P("q2", "PG ALPHA"), P("q3", "PG ECHO"), P("q4", "PG FOXTROT")] },
  ];
  const rows: ReadRow[] = [{ rank: 1, name: "PG DIVINE", kills: 1 }, { rank: 1, name: "PG ALPHA", kills: 1 }, { rank: 1, name: "PG ECHO", kills: 1 }, { rank: 1, name: "PG FOXTROT", kills: 0 }];
  ok("clear difference between lookalike teams: matched", matchBlocks(rows, twin)[0].registrationId === "T2");
  const vague: ReadRow[] = [{ rank: 1, name: "PG DIVINE", kills: 1 }, { rank: 1, name: "PG ALPHA", kills: 1 }];
  const m = matchBlocks(vague, twin)[0];
  ok("two teams fit equally: it must be reviewed, not trusted", m.status === "review");
}
{
  // one matching name out of four is not enough evidence to trust
  const rows: ReadRow[] = [{ rank: 4, name: "Mailo", kills: 0 }, { rank: 4, name: "Xx1", kills: 0 }, { rank: 4, name: "Xx2", kills: 0 }, { rank: 4, name: "Xx3", kills: 0 }];
  const b = matchBlocks(rows, roster)[0];
  ok("a single matching name is only a review, never 'matched'", b.status !== "matched");
}
{
  // a name that is alike but not alike enough (MUSAB / MUSKAN) must not be taken for the same player
  const other: RosterTeam[] = [{ registrationId: "X1", name: "Muskan's team", players: [P("m1", "MUSKAN")] }];
  ok("an alike-but-different name is not matched", matchBlocks([{ rank: 1, name: "MUSAB", kills: 1 }], other)[0].status === "unmatched");
  ok("a one-letter slip is matched", matchBlocks([{ rank: 1, name: "MUSKAM", kills: 1 }], other)[0].registrationId === "X1");
  ok("a solo player (one row, one player) can be fully trusted", matchBlocks([{ rank: 1, name: "MUSKAN", kills: 1 }], other)[0].status === "matched");
}
ok("one matching name out of two is not enough to pick a team", matchBlocks([{ rank: 2, name: "Mailo", kills: 0 }, { rank: 2, name: "Xx1", kills: 0 }], roster)[0].status === "unmatched");
ok("no teams registered: nothing matches, nothing crashes", matchBlocks(phone, []).every((b) => b.status === "unmatched" && b.registrationId === null));
ok("no rows: no blocks", matchBlocks([], roster).length === 0);

// ---- a scrolled list: several screenshots of one match ----------------------------------------------
{
  const s1 = parseModelText("16,LONELY 々 SAGGYY,0\n16,I,2\n16,SHAHZAD,0\n17,MUSAB,1\n17,FAISALexe,0").rows;
  const s2 = parseModelText("16,SHAHZAD,0\n16,ZEESHAN,0\n17,FAISALexe,0\n17,NEXAR,0\n17,NOYO,0").rows;
  const { rows, conflicts } = mergeScreens([s1, s2]);
  ok("players seen twice are listed once", rows.filter((r) => r.name === "SHAHZAD").length === 1 && rows.filter((r) => r.name === "FAISALexe").length === 1);
  ok("rank 16 has its four players across both screenshots", rows.filter((r) => r.rank === 16).length === 4);
  ok("rank 17 has its four players across both screenshots", rows.filter((r) => r.rank === 17).length === 4);
  ok("no conflict when both screenshots agree", conflicts.length === 0);
  const again = mergeScreens([s1, parseModelText("16,SHAHZAD,1").rows]);
  ok("kills that differ between screenshots are reported", again.conflicts.length === 1 && again.conflicts[0].name === "SHAHZAD");
  ok("the first reading is kept, never silently replaced", again.rows.find((r) => r.name === "SHAHZAD")!.kills === 0);
  const fill = mergeScreens([parseModelText("5,Foo,?").rows, parseModelText("5,Foo,3").rows]);
  ok("an unreadable value is filled in by a later screenshot", fill.rows[0].kills === 3 && fill.conflicts.length === 0);
  ok("different players with the same rank are not merged", mergeScreens([parseModelText("5,Alpha,1").rows, parseModelText("5,Zulu,1").rows]).rows.length === 2);
}

// ---- the tablet screenshot (small, 640x480): lower quality names ------------------------------------
{
  const tablet: RosterTeam[] = [
    { registrationId: "T-a", name: "SR", players: [P("s1", "MAMBAxSR"), P("s2", "Top ALI"), P("s3", "DAAKUxSR"), P("s4", "SENIOR")] },
    { registrationId: "T-b", name: "Hafee", players: [P("h1", "WARDAAT Hafee"), P("h2", "295Shani"), P("h3", "Wムラノム"), P("h4", "尺モリモリラ")] },
    { registrationId: "T-c", name: "NO X", players: [P("n1", "Xシ→NO←シX"), P("n2", "IGLxKING")] },
    { registrationId: "T-d", name: "Yousaf", players: [P("y1", "4E†-YOUSAFxt"), P("y2", "卐bTTロ-777"), P("y3", "Mr SARKAR"), P("y4", "Legend jhonny")] },
  ];
  const read = parseModelText([
    "1,MAMBAxSR,2", "1,TopALI,0", "1,DAAKUxSR,4", "1,SENIOR,5",
    "2,WARDAAT Hafee,1", "2,295Shani,1",
    "3,XシNO←シX,0", "3,IGLxKING,1",
    "4,4EYOUSAFxt,2", "4,艾Mr 々 SARKAR金,0", "4,Legend 彡 jhanny,0",
  ].join("\n")).rows;
  const blocks = matchBlocks(read, tablet);
  ok("a team with two names read out of four is still found", blocks[1].registrationId === "T-b");
  ok("so is one whose names were misread a little", blocks[3].registrationId === "T-d");
  ok("every rank went to its own team", blocks.map((b) => b.registrationId).join() === "T-a,T-b,T-c,T-d");
  const res = toResultRows(blocks, 25);
  ok("kills of the winner add up (2+0+4+5)", res.results.find((x) => x.registrationId === "T-a")?.kills === 11);
  ok("a team missing some players read only gets the kills that were read", res.results.find((x) => x.registrationId === "T-b")?.kills === 2);
}

// ---- what may be applied -----------------------------------------------------------------------------
{
  const blocks = matchBlocks(phone, roster);
  const bad = blocks.map((b) => ({ ...b }));
  bad[1] = { ...bad[1], rank: 1 };
  ok("two teams with the same rank is a problem", toResultRows(bad, 18).problems.some((p) => /twice/.test(p)));
  const high = toResultRows(blocks, 10);
  ok("a rank above the number of teams is a problem", high.problems.some((p) => /more than the 10 teams/.test(p)));
  const unk = blocks.map((b) => ({ ...b, rows: b.rows.map((r) => ({ ...r })) }));
  unk[0].rows[0].read = { ...unk[0].rows[0].read, kills: null };
  ok("an unreadable kills count blocks that team", toResultRows(unk, 18).problems.some((p) => /couldn't be read/.test(p)));
  ok("and that team is not proposed", !toResultRows(unk, 18).results.some((x) => x.registrationId === "R-alpha"));
  const lost = matchBlocks(phone.filter((r) => r.rank !== 2), roster.filter((t) => t.registrationId !== "R-bravo" && t.registrationId !== "R-alpha"));
  ok("an unmatched block is a problem to fix first", toResultRows(lost, 18).problems.some((p) => /no team matched/.test(p)));
  const huge = blocks.map((b) => ({ ...b, rows: b.rows.map((r) => ({ ...r })) }));
  huge[0].rows[0].read = { ...huge[0].rows[0].read, kills: 150 };
  ok("an impossible kills count is a problem", toResultRows(huge, 18).problems.some((p) => /too many/.test(p)));
}


// ---- the organizer's corrections ---------------------------------------------------------------------
{
  const none = new Map<string, string>();
  ok("with no corrections it is the plain match", matchWithOverrides(phone, roster, none, EMPTY_OVERRIDES).map((b) => b.registrationId).join() === "R-alpha,R-bravo,R-char,R-delta,R-echo");
  ok("every row carries its key", matchWithOverrides(phone, roster, none, EMPTY_OVERRIDES).every((b) => b.rows.every((r) => r.key === rowKey(r.read.key ? { rank: phone.find((p) => p.name === r.read.name)!.rank, name: r.read.name } : r.read))));
  const k = rowKey({ rank: 16, name: "I" });
  ok("a row key ignores case and symbols", rowKey({ rank: 3, name: "PG ヽ DIVINE★" }) === rowKey({ rank: 3, name: "pg ヽ divine" }));

  const removed = matchWithOverrides(phone, roster, none, parseOverrides({ rows: { [k]: { remove: true } } }));
  ok("a removed row is gone", removed.find((b) => b.rank === 16)!.rows.length === 3);

  const kills = matchWithOverrides(phone, roster, none, parseOverrides({ rows: { [k]: { kills: 5 } } }));
  ok("a corrected kills count is used", toResultRows(kills, 18).results.find((x) => x.registrationId === "R-char")?.kills === 5);

  const moved = matchWithOverrides(phone, roster, none, parseOverrides({ rows: { [rowKey({ rank: 18, name: "سلمان" })]: { rank: 17 } } }));
  ok("a corrected rank moves the row to that team's block", moved.find((b) => b.rank === 17)!.rows.length === 5 && moved.find((b) => b.rank === 18)!.rows.length === 3);

  const forceTeam = matchWithOverrides(phone, roster, none, parseOverrides({ teams: { "18": "R-idle" } }));
  const f18 = forceTeam.find((b) => b.rank === 18)!;
  ok("a team picked by hand is used for that rank", f18.registrationId === "R-idle" && f18.status === "matched");
  ok("and the team that block would have had is free again", forceTeam.filter((b) => b.registrationId === "R-echo").length === 0);
  const steal = matchWithOverrides(phone, roster, none, parseOverrides({ teams: { "18": "R-alpha" } }));
  ok("a team picked by hand is not given to any other block", steal.filter((b) => b.registrationId === "R-alpha").length === 1 && steal.find((b) => b.rank === 1)!.registrationId === null);
  const noTeam = matchWithOverrides(phone, roster, none, parseOverrides({ teams: { "17": null } }));
  ok("'no team' leaves the block unmatched", noTeam.find((b) => b.rank === 17)!.registrationId === null);
  ok("a team that is no longer in the match is ignored", matchWithOverrides(phone, roster, none, parseOverrides({ teams: { "18": "R-gone" } })).find((b) => b.rank === 18)!.registrationId === "R-echo");

  const lone = phone.map((r) => (r.name === "I" ? { ...r, name: "l" } : r));
  const lk = rowKey({ rank: 16, name: "l" });
  const pick = matchWithOverrides(lone, roster, none, parseOverrides({ players: { [lk]: "c2" } }));
  ok("a player picked by hand is that row's player", pick.find((b) => b.rank === 16)!.rows.find((r) => r.key === lk)!.playerId === "c2");
  const swap = matchWithOverrides(phone, roster, none, parseOverrides({ players: { [rowKey({ rank: 16, name: "SHAHZAD" })]: "c4" } }));
  const c16 = swap.find((b) => b.rank === 16)!;
  ok("a player is never on two rows: the earlier row lets go", c16.rows.filter((r) => r.playerId === "c4").length === 1 && c16.rows.find((r) => r.read.name === "ZEESHAN")!.playerId === null);

  // patches
  let ov = applyOverridesPatch(EMPTY_OVERRIDES, { rows: { [k]: { kills: 3 } }, teams: { "16": "R-char" }, players: { [k]: "c2" } });
  ok("a patch adds corrections", ov.rows[k].kills === 3 && ov.teams["16"] === "R-char" && ov.players[k] === "c2");
  ov = applyOverridesPatch(ov, { rows: { [k]: { remove: true } } });
  ok("a later patch to a row adds to it, not replaces it", ov.rows[k].kills === 3 && ov.rows[k].remove === true);
  ov = applyOverridesPatch(ov, { rows: { [k]: null }, teams: { "16": "auto" }, players: { [k]: "auto" } });
  ok("null / auto take a correction back", Object.keys(ov.rows).length === 0 && Object.keys(ov.teams).length === 0 && Object.keys(ov.players).length === 0);
  ok("null on a team or player means none, and is kept", applyOverridesPatch(EMPTY_OVERRIDES, { teams: { "4": null }, players: { x: null } }).teams["4"] === null);
  ok("bad input is dropped, not trusted", (() => { const o = parseOverrides({ rows: { a: { rank: -4, kills: 500, remove: "yes" }, b: { kills: 7 } }, teams: { t: 5, u: "" }, players: "no" }); return !("a" in o.rows) && o.rows.b.kills === 7 && Object.keys(o.teams).length === 0 && Object.keys(o.players).length === 0; })());
  ok("junk is an empty set of corrections", parseOverrides("x").rows && Object.keys(parseOverrides(null).rows).length === 0);
  ok("an over-long key is dropped", Object.keys(parseOverrides({ rows: { ["k".repeat(500)]: { kills: 1 } } }).rows).length === 0);
}

if (fails) { console.log(`\n${fails} check(s) FAILED`); process.exit(1); }
console.log("\nAll result-import checks passed.");
