// Scrim series with a cash prize pool and structured rules: validation, every generated session getting the
// prize and rules, and edits that protect sessions players already joined. Needs a Postgres with all
// migrations applied (see phase8-1-test.ts).
import { prisma } from "../lib/prisma";
import { createSeries, updateSeries, getSeriesPublic } from "../lib/services/scrim-series";
import { createBooking } from "../lib/services/series-booking";
import { validateSeries, dateInZone } from "../lib/scrim-series-rules";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };
const code = (r: unknown) => (r && typeof r === "object" && "error" in r ? (r as { error: string }).error : null);
const TZ = "Asia/Karachi";
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const today = dateInZone(new Date(), TZ);
const pro = { maxScrimSeries: 3, maxSeriesDays: 93, maxSlotsPerDay: 4 };
const good = { name: "Night", gameId: "g", mode: "solo", maxTeams: 10, entryType: "free", timezone: TZ, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], slotTimes: ["20:00"], startDate: today, endDate: addDays(today, 20) };
const tiers3 = [{ from: 1, to: 1, amount: 5 }, { from: 2, to: 2, amount: 3 }, { from: 3, to: 3, amount: 2 }];
const rules2 = [{ title: "No teaming", description: "Do not team up with other squads.", action: "disqualification" }, { title: "Late join", description: "Join the room on time.", action: "point_deduction", penaltyPoints: 2 }];

async function main() {
  // ---- prize validation ----
  const okPrize = validateSeries({ ...good, prizePoolAmount: 10, prizePoolCurrency: "USD", prizeTiers: tiers3 }, pro, 0);
  ok("prize: a pool split completely by place is accepted", okPrize.ok && okPrize.value.prizePoolAmount === 10 && okPrize.value.prizePoolCurrency === "USD" && okPrize.value.prizeTiers.length === 3);
  ok("prize: a range of places paying the same each works (4th-8th)", validateSeries({ ...good, prizePoolAmount: 20, prizePoolCurrency: "USD", prizeTiers: [{ from: 1, to: 1, amount: 10 }, { from: 2, to: 6, amount: 2 }] }, pro, 0).ok);
  ok("prize: a split that doesn't add up to the pool is refused", !validateSeries({ ...good, prizePoolAmount: 10, prizePoolCurrency: "USD", prizeTiers: [{ from: 1, to: 1, amount: 5 }, { from: 2, to: 2, amount: 3 }] }, pro, 0).ok);
  ok("prize: paying out more than the pool is refused", !validateSeries({ ...good, prizePoolAmount: 10, prizePoolCurrency: "USD", prizeTiers: [{ from: 1, to: 1, amount: 8 }, { from: 2, to: 2, amount: 8 }] }, pro, 0).ok);
  ok("prize: a pool with no split is refused", !validateSeries({ ...good, prizePoolAmount: 10, prizePoolCurrency: "USD", prizeTiers: [] }, pro, 0).ok);
  ok("prize: a currency is required and must be supported", !validateSeries({ ...good, prizePoolAmount: 10, prizeTiers: tiers3 }, pro, 0).ok && !validateSeries({ ...good, prizePoolAmount: 10, prizePoolCurrency: "XXX", prizeTiers: tiers3 }, pro, 0).ok);
  ok("prize: a split without a pool is refused, and a pool of 0 means no prize", !validateSeries({ ...good, prizeTiers: tiers3 }, pro, 0).ok && (() => { const r = validateSeries({ ...good, prizePoolAmount: 0, prizeTiers: [] }, pro, 0); return r.ok && r.value.prizePoolAmount === null && r.value.prizeTiers.length === 0; })());
  ok("prize: nonsense amounts are refused", !validateSeries({ ...good, prizePoolAmount: -5, prizePoolCurrency: "USD", prizeTiers: tiers3 }, pro, 0).ok && !validateSeries({ ...good, prizePoolAmount: "abc", prizePoolCurrency: "USD", prizeTiers: tiers3 }, pro, 0).ok);
  ok("prize: overlapping places are refused", !validateSeries({ ...good, prizePoolAmount: 10, prizePoolCurrency: "USD", prizeTiers: [{ from: 1, to: 2, amount: 3 }, { from: 2, to: 3, amount: 2 }] }, pro, 0).ok);

  // ---- rules validation ----
  const sr = validateSeries({ ...good, rules: rules2 }, pro, 0);
  ok("rules: structured rules are accepted, with what happens when broken", sr.ok && sr.value.rules.length === 2 && sr.value.rules[0].action === "disqualification" && sr.value.rules[1].penaltyPoints === 2);
  ok("rules: structured rules replace the older text", sr.ok && sr.value.rulesText === null);
  ok("rules: an unknown consequence is refused", !validateSeries({ ...good, rules: [{ description: "Be nice", action: "ban_for_life" }] }, pro, 0).ok);
  ok("rules: point deduction needs the points", !validateSeries({ ...good, rules: [{ description: "Be late", action: "point_deduction" }] }, pro, 0).ok);
  ok("rules: a rule needs wording", !validateSeries({ ...good, rules: [{ title: "x", description: "", action: "warning" }] }, pro, 0).ok);
  const legacy = validateSeries({ ...good, rulesText: "No emulators\nNo teaming" }, pro, 0);
  ok("rules: the older one-rule-per-line text still works", legacy.ok && legacy.value.rules.length === 2 && legacy.value.rulesText === "No emulators\nNo teaming");

  // ---- the database ----
  await prisma.user.createMany({ data: ["orgU", "p1"].map((u) => ({ id: u, email: `${u}@x.com`, displayName: u, kycStatus: "approved" as const })) });
  await prisma.organizerProfile.create({ data: { userId: "orgU", orgName: "Night Org", planCode: "organizer_pro", createdAt: new Date(Date.now() - 400 * 86400000) } });
  await prisma.playerProfile.create({ data: { userId: "p1", firstName: "p1", lastName: "P", birthDate: new Date("2000-01-01"), planCode: "player_basic" } });
  const game = await prisma.game.create({ data: { name: "Game A", isApproved: true } });
  const base = { gameId: game.id, mode: "solo", maxTeamSize: 1, maxTeams: 10, timezone: TZ, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], slotTimes: ["20:00"], startDate: today, endDate: addDays(today, 30), entryType: "free" };

  const big = await createSeries("orgU", { ...base, name: "Big Prize", prizePoolAmount: 100000, prizePoolCurrency: "USD", prizeTiers: [{ from: 1, to: 1, amount: 100000 }] });
  ok("create: a prize beyond the new-organizer limit is refused with the usual message, and nothing is made", code(big) === "trust_limit" && (await prisma.scrimSeries.count()) === 0);

  const made = await createSeries("orgU", { ...base, name: "Prize Nights", prizePoolAmount: 10, prizePoolCurrency: "USD", prizeTiers: tiers3, rules: rules2 });
  ok("create: a series with a prize and structured rules is made", !code(made));
  const sid = (made as { data: { id: string } }).data.id;
  const series = await prisma.scrimSeries.findUniqueOrThrow({ where: { id: sid } });
  ok("create: the prize and rules are stored on the series", Number(series.prizePoolAmount!.toString()) === 10 && series.prizePoolCurrency === "USD" && Array.isArray(series.prizeTiers) && (series.prizeTiers as unknown[]).length === 3 && Array.isArray(series.rules) && (series.rules as unknown[]).length === 2 && series.rulesText === null);
  const S = await prisma.tournament.findMany({ where: { seriesId: sid }, orderBy: { startAt: "asc" }, include: { prizeTiers: true, rules: true } });
  ok("generate: sessions were made and published", S.length >= 13 && S.every((t) => t.status === "published"));
  ok("generate: every session carries the prize pool and the split by place", S.every((t) => Number(t.prizePoolAmount!.toString()) === 10 && t.prizePoolCurrency === "USD" && t.prizeTiers.length === 3 && t.prizeTiers.map((x) => Number(x.amount.toString())).sort().join() === "2,3,5"));
  ok("generate: every session carries the rules with their consequences", S.every((t) => t.rules.length === 2 && t.rules.some((r) => r.action === "disqualification") && t.rules.some((r) => r.action === "point_deduction" && r.penaltyPoints === 2)));

  const pub = await getSeriesPublic(series.slug);
  ok("public: the series page gets the prize split and the rule list", !!pub && pub.series.prizePoolAmount === 10 && pub.series.prizeSplit.length === 3 && pub.series.ruleList.length === 2 && pub.series.ruleList[0].title === "No teaming");

  // ---- editing protects sessions with players ----
  const b = await createBooking("p1", series.slug, { sessionIds: [S[0].id] });
  ok("setup: one session has a player", !code(b));
  const edit = await updateSeries("orgU", sid, { prizePoolAmount: 12, prizePoolCurrency: "USD", prizeTiers: [{ from: 1, to: 1, amount: 6 }, { from: 2, to: 2, amount: 4 }, { from: 3, to: 3, amount: 2 }], rules: [{ title: "Fair play", description: "Play fair.", action: "warning" }] });
  const after = await prisma.tournament.findMany({ where: { seriesId: sid, startAt: { gt: new Date() } }, orderBy: { startAt: "asc" }, include: { prizeTiers: true, rules: true } });
  const free = after.filter((t) => t.id !== S[0].id);
  ok("edit: reports the sessions it updated and the one it kept", !code(edit) && (edit as { data: { keptWithPlayers: number; updatedSessions: number } }).data.keptWithPlayers === 1 && (edit as { data: { updatedSessions: number } }).data.updatedSessions === free.length);
  ok("edit: sessions nobody joined get the new pool and split", free.every((t) => Number(t.prizePoolAmount!.toString()) === 12 && t.prizeTiers.map((x) => Number(x.amount.toString())).sort().join() === "2,4,6"));
  ok("edit: sessions nobody joined get the new rules", free.every((t) => t.rules.length === 1 && t.rules[0].title === "Fair play"));
  const kept = after.find((t) => t.id === S[0].id)!;
  ok("edit: the session a player joined keeps its original prize and rules", Number(kept.prizePoolAmount!.toString()) === 10 && kept.prizeTiers.length === 3 && kept.rules.length === 2);
  ok("edit: a bad split is refused and nothing changes", code(await updateSeries("orgU", sid, { prizePoolAmount: 12, prizePoolCurrency: "USD", prizeTiers: [{ from: 1, to: 1, amount: 6 }] })) === "validation_error" && Number((await prisma.scrimSeries.findUniqueOrThrow({ where: { id: sid } })).prizePoolAmount!.toString()) === 12);
  ok("edit: raising the prize beyond the new-organizer limit is refused", code(await updateSeries("orgU", sid, { prizePoolAmount: 100000, prizePoolCurrency: "USD", prizeTiers: [{ from: 1, to: 1, amount: 100000 }] })) === "trust_limit");
  const noPrize = await updateSeries("orgU", sid, { prizePoolAmount: "", prizeTiers: [] });
  const cleared = await prisma.tournament.findMany({ where: { seriesId: sid, startAt: { gt: new Date() }, id: { not: S[0].id } }, include: { prizeTiers: true } });
  ok("edit: removing the prize clears it from the open sessions", !code(noPrize) && cleared.every((t) => t.prizePoolAmount === null && t.prizeTiers.length === 0));

  // ---- an older series with text rules keeps working, and can move to structured rules ----
  const old = await createSeries("orgU", { ...base, name: "Old Rules", rulesText: "No emulators\nNo teaming" });
  const oid = (old as { data: { id: string } }).data.id;
  const O = await prisma.tournament.findMany({ where: { seriesId: oid }, include: { rules: true } });
  ok("legacy: text rules still become rules on every session", !code(old) && O.length > 5 && O.every((t) => t.rules.length === 2));
  await updateSeries("orgU", oid, { rules: [{ title: "One rule", description: "Be kind.", action: "warning" }] });
  const O2 = await prisma.tournament.findMany({ where: { seriesId: oid, startAt: { gt: new Date() } }, include: { rules: true } });
  const so = await prisma.scrimSeries.findUniqueOrThrow({ where: { id: oid } });
  ok("legacy: switching to structured rules replaces them everywhere and clears the old text", O2.every((t) => t.rules.length === 1 && t.rules[0].title === "One rule") && so.rulesText === null && Array.isArray(so.rules));

  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  await prisma.$disconnect();
  process.exit(fails ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
