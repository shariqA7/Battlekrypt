// Pure checks for lib/scan-pack-rules.ts and lib/result-import-client.ts (no database, no browser).
// Run: npx tsx scripts/scan-pack-test.ts
import { MAX_PACKS_PER_REQUEST, packTotals, parsePackSettings, parsePacks } from "../lib/scan-pack-rules";
import { balanceLine, edit, uploadAll, wholeInRange, type SendResult } from "../lib/result-import-client";
import { summarizeImages, usdLabel, type CostRow } from "../lib/import-cost";
import { EMPTY_OVERRIDES, applyOverridesPatch, matchWithOverrides, rowKey, type ReadRow, type RosterTeam } from "../lib/result-import-match";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };

// ---- packs -------------------------------------------------------------------------------------------
ok("1 pack is fine", parsePacks(1) === 1 && parsePacks("1") === 1);
ok("a digit string is fine", parsePacks(" 3 ") === 3);
ok(`the most is ${MAX_PACKS_PER_REQUEST}`, parsePacks(MAX_PACKS_PER_REQUEST) === MAX_PACKS_PER_REQUEST && parsePacks(MAX_PACKS_PER_REQUEST + 1) === null);
ok("0, negative, fractions and text are refused", parsePacks(0) === null && parsePacks(-1) === null && parsePacks(1.5) === null && parsePacks("two") === null && parsePacks(null) === null && parsePacks("1e3") === null);
ok("scans and total price for packs", (() => { const t = packTotals(3, 1000, 4.99); return t.scans === 3000 && t.total === 14.97; })());
ok("money is rounded to cents", packTotals(3, 1000, 0.1).total === 0.3);

ok("settings: only the fields sent are returned", (() => { const r = parsePackSettings({ importEnabled: false }); return r.ok && Object.keys(r.value).join() === "importEnabled" && r.value.importEnabled === false; })());
ok("settings: a pack size in range", (() => { const r = parsePackSettings({ scanPackSize: 1000 }); return r.ok && r.value.scanPackSize === 1000; })());
ok("settings: a pack size of 5 or 2.5 is refused", !parsePackSettings({ scanPackSize: 5 }).ok && !parsePackSettings({ scanPackSize: 2.5 }).ok && !parsePackSettings({ scanPackSize: 1e9 }).ok);
ok("settings: a price, rounded to cents", (() => { const r = parsePackSettings({ scanPackPriceAmount: 4.999, scanPackPriceCurrency: "USD" }); return r.ok && r.value.scanPackPriceAmount === 5 && r.value.scanPackPriceCurrency === "USD"; })());
ok("settings: null price = not for sale", (() => { const r = parsePackSettings({ scanPackPriceAmount: null }); return r.ok && r.value.scanPackPriceAmount === null; })());
ok("settings: a price of 0 or below is refused", !parsePackSettings({ scanPackPriceAmount: 0 }).ok && !parsePackSettings({ scanPackPriceAmount: -2 }).ok && !parsePackSettings({ scanPackPriceAmount: "5" }).ok);
ok("settings: an unknown currency is refused", !parsePackSettings({ scanPackPriceCurrency: "XXX" }).ok);
ok("settings: junk is refused", !parsePackSettings(null).ok && !parsePackSettings([]).ok && !parsePackSettings({ importEnabled: "yes" }).ok);

// ---- sending a batch ----------------------------------------------------------------------------------
const ok1: SendResult = { ok: true, rowsRead: 20 };
const bad = (code: string): SendResult => ({ ok: false, code, message: `msg ${code}` });
const script = (results: SendResult[]) => async (_: string, i: number) => results[i];
(async () => {
  const files = ["a", "b", "c", "d", "e"];
  let s = await uploadAll(files, script([ok1, ok1, ok1, ok1, ok1]));
  ok("all read", s.read === 5 && s.stoppedBy === null && s.held === 0);
  s = await uploadAll(files, script([ok1, bad("duplicate"), ok1, bad("bad_image"), ok1]));
  ok("a copy or a bad image only skips that file", s.read === 3 && s.skipped.length === 2 && s.stoppedBy === null);
  ok("skipped files say which and why", s.skipped[0].index === 1 && s.skipped[0].message === "msg duplicate");
  s = await uploadAll(files, script([ok1, ok1, bad("no_scans"), ok1, ok1]));
  ok("out of scans stops the batch and holds the rest (the one refused and those after)", s.read === 2 && s.stoppedBy === "no_scans" && s.held === 3);
  {
    let sent = 0;
    await uploadAll(files, async (_, i) => { sent++; return i === 1 ? bad("no_scans") : ok1; });
    ok("nothing after the refusal was sent", sent === 2);
  }
  s = await uploadAll(files, script([ok1, bad("model_failed"), ok1, ok1, ok1]));
  ok("a failed read (not counted) skips that file and carries on", s.read === 4 && s.skipped.length === 1 && s.stoppedBy === null);
  s = await uploadAll(files, script([ok1, bad("disabled"), ok1, ok1, ok1]));
  ok("'switched off' stops everything, with its message", s.stoppedBy === "fatal" && s.fatalMessage === "msg disabled" && s.held === 4);
  s = await uploadAll(files, script([bad("rate_limit"), ok1, ok1, ok1, ok1]));
  ok("rate limiting stops the batch", s.stoppedBy === "fatal" && s.read === 0);
  s = await uploadAll(files, script([{ ok: true, rowsRead: 0 }, ok1, ok1, ok1, ok1]));
  ok("a screenshot with no results is counted apart", s.empty === 1 && s.read === 4);
  s = await uploadAll([], script([]));
  ok("an empty batch does nothing", s.read === 0 && s.stoppedBy === null);
  const steps: number[] = [];
  await uploadAll(files.slice(0, 3), script([ok1, ok1, ok1]), (i) => steps.push(i));
  ok("progress is reported file by file, in order", steps.join() === "0,1,2");
  const order: string[] = [];
  await uploadAll(files.slice(0, 3), async (f) => { order.push(`start-${f}`); await new Promise((r) => setTimeout(r, 5)); order.push(`end-${f}`); return ok1; });
  ok("files are sent one at a time, not all at once", order.join() === "start-a,end-a,start-b,end-b,start-c,end-c");

  // ---- the correction bodies are what the server understands ------------------------------------------
  const P = (playerId: string, ign: string) => ({ playerId, ign });
  const teams: RosterTeam[] = [
    { registrationId: "A", name: "Alpha", players: [P("a1", "Zed"), P("a2", "Yan")] },
    { registrationId: "B", name: "Bravo", players: [P("b1", "Xia"), P("b2", "Wen")] },
  ];
  const rows: ReadRow[] = [{ rank: 1, name: "Zed", kills: 1 }, { rank: 1, name: "Yan", kills: 2 }, { rank: 2, name: "Xia", kills: 0 }, { rank: 2, name: "Wen", kills: 3 }];
  const kz = rowKey(rows[0]);
  const none = new Map<string, string>();
  const apply = (...patches: unknown[]) => matchWithOverrides(rows, teams, none, patches.reduce<ReturnType<typeof applyOverridesPatch>>((o, p) => applyOverridesPatch(o, p), EMPTY_OVERRIDES));
  ok("edit.kills changes the kills", apply(edit.kills(kz, 7))[0].rows[0].read.kills === 7);
  ok("edit.rank moves the row", apply(edit.rank(kz, 2)).find((b) => b.rank === 2)!.rows.length === 3);
  ok("edit.remove removes, and edit.remove(false) puts it back", apply(edit.remove(kz, true))[0].rows.length === 1 && apply(edit.remove(kz, true), edit.remove(kz, false))[0].rows.length === 2);
  ok("edit.team picks a team, 'auto' gives it back", apply(edit.team(2, "A")).find((b) => b.rank === 2)!.registrationId === "A" && apply(edit.team(2, "A"), edit.team(2, "auto")).find((b) => b.rank === 2)!.registrationId === "B");
  ok("edit.team(null) means 'no team'", apply(edit.team(2, null)).find((b) => b.rank === 2)!.registrationId === null);
  ok("edit.player picks a player", apply(edit.player(kz, "a2"))[0].rows.find((r) => r.key === kz)!.playerId === "a2");
  ok("a block with no rank is keyed '?'", Object.keys(edit.team(null, "A").teams)[0] === "?");

  // ---- small helpers ------------------------------------------------------------------------------------
  ok("wholeInRange accepts a number in range", wholeInRange("12", 1, 99) === 12 && wholeInRange(" 7 ", 0, 99) === 7);
  ok("wholeInRange refuses blanks, text, fractions and out of range", wholeInRange("", 1, 99) === null && wholeInRange("a", 1, 99) === null && wholeInRange("1.5", 1, 99) === null && wholeInRange("100", 1, 99) === null && wholeInRange("0", 1, 99) === null);
  ok("balance line says scans and matches", balanceLine({ totalLeft: 420, matchesLeft: 52 }) === "420 scans left · about 52 matches");
  ok("balance line with one scan, and with none", balanceLine({ totalLeft: 1, matchesLeft: 0 }) === "1 scan left · about 0 matches" && balanceLine({ totalLeft: 0, matchesLeft: 0 }) === "0 scans left");

  // ---- the cost view ---------------------------------------------------------------------------------
  const cr = (o: Partial<CostRow>): CostRow => ({ status: "done", source: "plan", costUsd: 0.0004, inputTokens: 1900, outputTokens: 300, cacheReadTokens: 0, organizerId: "o1", orgName: "One", ...o });
  const sum = summarizeImages([cr({}), cr({}), cr({ source: "pack", costUsd: 0.0006 }), cr({ status: "failed", costUsd: null }), cr({ status: "reserved", costUsd: null }), cr({ organizerId: "o2", orgName: "Two" })]);
  ok("scans read are counted, failed and in-flight apart", sum.read === 4 && sum.failed === 1 && sum.inFlight === 1);
  ok("plan and pack scans are split", sum.fromPlan === 3 && sum.fromPacks === 1);
  ok("cost adds up only the reads (a failed call is not billed to anyone)", sum.costUsd === 0.0018);
  ok("average cost per scan", sum.avgCostUsd === 0.00045);
  ok("tokens add up", sum.inputTokens === 7600 && sum.outputTokens === 1200);
  ok("the busiest organizer is first", sum.topOrganizers[0].organizerId === "o1" && sum.topOrganizers[0].scans === 3 && sum.topOrganizers[1].scans === 1);
  const empty = summarizeImages([]);
  ok("no reads: zeros, no divide by zero", empty.read === 0 && empty.avgCostUsd === 0 && empty.topOrganizers.length === 0);
  ok("a missing cost counts as 0", summarizeImages([cr({ costUsd: null })]).costUsd === 0);
  ok("only the top N organizers are listed", summarizeImages(Array.from({ length: 15 }, (_, i) => cr({ organizerId: `o${i}`, orgName: `O${i}` })), 10).topOrganizers.length === 10);
  ok("dollar labels", usdLabel(0) === "$0" && usdLabel(0.00046) === "$0.0005" && usdLabel(12.346) === "$12.35");

  if (fails) { console.log(`\n${fails} check(s) FAILED`); process.exit(1); }
  console.log("\nAll scan-pack and import-client checks passed.");
})();
