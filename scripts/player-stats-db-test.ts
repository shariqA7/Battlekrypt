// Player stats against a real database: the basics for everyone, the extended view and CSV export for paid plans only,
// kills (exact for solo, per-player for teams, unknown when only team totals were entered), and rating history.
// Needs a Postgres with all migrations applied (see phase8-1-test.ts).
import { prisma } from "../lib/prisma";
import { awardTournamentRatings } from "../lib/services/ratings";
import { updateTournamentStatus } from "../lib/services/tournaments";
import { exportMyStats, getMyStats, getPublicBasicStats } from "../lib/services/player-stats";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };

async function main() {
  const names = ["org", "free", "paid", "mate", "rival", "rival2"];
  await prisma.user.createMany({ data: names.map((u) => ({ id: u, email: `${u}@x.com`, displayName: u })) });
  await prisma.plan.upsert({ where: { code: "player_stats_test" }, update: {}, create: { code: "player_stats_test", audience: "player", name: "Stats test", isPaid: true, limits: { extendedStats: true } } });
  const P: Record<string, { id: string }> = {};
  for (const u of names.filter((n) => n !== "org")) {
    P[u] = await prisma.playerProfile.create({ data: { userId: u, firstName: u, lastName: "x", birthDate: new Date("2000-01-01"), planCode: u === "paid" ? "player_stats_test" : "player_free" } });
  }
  const org = await prisma.organizerProfile.create({ data: { userId: "org", orgName: "Org", planCode: "organizer_pro" } });
  const solo = await prisma.game.create({ data: { name: "Solo Stats Game", isApproved: true } });
  const squad = await prisma.game.create({ data: { name: "Squad Stats Game", isApproved: true, teamSizeMax: 4 } });
  const base = { organizerId: org.id, type: "tournament" as const, entryType: "free" as const, maxTeams: 8, format: "points_table" as const, status: "completed" as const, completedAt: new Date("2026-12-01") };

  // ---- a solo tournament (placement 1 for "paid", 2 for "free", 3 for "rival"), with team-level match results
  const t1 = await prisma.tournament.create({ data: { ...base, gameId: solo.id, slug: "solo-a", name: "=HYPERLINK(\"http://evil\")", mode: "solo", competitiveTier: "B" } });
  const reg = async (tId: string, u: string, placement: number | null) => prisma.registration.create({ data: { tournamentId: tId, playerId: P[u].id, status: "approved", placement } });
  const r1 = { paid: await reg(t1.id, "paid", 1), free: await reg(t1.id, "free", 2), rival: await reg(t1.id, "rival", 3) };
  const m1 = await prisma.matchRoom.create({ data: { tournamentId: t1.id, number: 1, startAt: new Date("2026-11-30") } });
  const m2 = await prisma.matchRoom.create({ data: { tournamentId: t1.id, number: 2, startAt: new Date("2026-11-30T20:00:00Z") } });
  await prisma.matchResult.createMany({ data: [
    { matchRoomId: m1.id, registrationId: r1.paid.id, placement: 1, kills: 7 }, { matchRoomId: m2.id, registrationId: r1.paid.id, placement: 2, kills: 3 },
    { matchRoomId: m1.id, registrationId: r1.free.id, placement: 2, kills: 2 }, { matchRoomId: m2.id, registrationId: r1.free.id, placement: 1, kills: 5 },
  ] });

  // ---- a squad tournament: "paid" and "mate" are one entry. Per-player kills were entered for match 1 (mate absent), not for match 2.
  const t2 = await prisma.tournament.create({ data: { ...base, gameId: squad.id, slug: "squad-a", name: "Squad A", mode: "squad", maxTeamSize: 4, competitiveTier: "none" } });
  const te = await prisma.teamEntry.create({ data: { tournamentId: t2.id, name: "Duo", members: { create: [{ playerId: P.paid.id, inGameName: "PaidTag" }, { playerId: P.mate.id, inGameName: "MateTag" }] } } });
  const sreg = await prisma.registration.create({ data: { tournamentId: t2.id, teamEntryId: te.id, status: "approved", placement: 5 } });
  const s1 = await prisma.matchRoom.create({ data: { tournamentId: t2.id, number: 1, startAt: new Date("2026-11-29") } });
  const s2 = await prisma.matchRoom.create({ data: { tournamentId: t2.id, number: 2, startAt: new Date("2026-11-29T20:00:00Z") } });
  await prisma.matchResult.createMany({ data: [{ matchRoomId: s1.id, registrationId: sreg.id, placement: 4, kills: 6 }, { matchRoomId: s2.id, registrationId: sreg.id, placement: 6, kills: 4 }] });
  await prisma.playerMatchKills.create({ data: { matchRoomId: s1.id, registrationId: sreg.id, playerId: P.paid.id, kills: 6 } }); // mate has no row: absent from match 1

  // ---- a tournament that isn't completed doesn't count
  const t3 = await prisma.tournament.create({ data: { ...base, status: "in_progress", gameId: solo.id, slug: "solo-live", name: "Still running", mode: "solo" } });
  await reg(t3.id, "paid", 1);

  // ---------- free plan: the basics ----------
  const f = await getMyStats("free");
  ok("a free player gets the basics", f !== null && f.extended === false && f.more === null);
  ok("tournaments, wins and top-3 are counted from COMPLETED tournaments with a placement", f?.overall.tournaments === 1 && f.overall.wins === 0 && f.overall.podiums === 1);
  ok("the free view has the game and mode breakdown, nothing deeper", f?.games.length === 1 && !("avgPlacement" in f.games[0]));
  const ex = await exportMyStats("free", "summary");
  ok("a free player can't export", "error" in ex && ex.error === "extended_stats_required");
  ok("a user with no player profile gets nothing", (await getMyStats("org")) === null);

  // ---------- paid plan: the extended view ----------
  const p = await getMyStats("paid");
  ok("a paid player gets the extended view", p?.extended === true && p.more !== null);
  const solog = p!.more!.games.find((g) => g.gameId === solo.id);
  const squadg = p!.more!.games.find((g) => g.gameId === squad.id);
  ok("solo game: 1 tournament, a win, 2 matches, average match place 1.5", solog?.tournaments === 1 && solog.wins === 1 && solog.matches === 2 && solog.avgMatchPlacement === 1.5);
  ok("solo game: kills are the player's own (team totals are exact for a solo player): 10, 5 per match", solog?.kills === 10 && solog.killsPerMatch === 5 && solog.bestMatchKills === 7);
  ok("the in-progress tournament is not counted", p!.more!.overall.tournaments === 2);
  ok("squad game: placement 5 counts as played but no podium", squadg?.tournaments === 1 && squadg.podiums === 0);
  ok("squad game: match with a per-player list uses the player's row (6 kills)", squadg?.kills === 6 && squadg.bestMatchKills === 6);
  ok("squad game: a match with only team totals gives UNKNOWN kills, so it isn't averaged in", squadg?.killsPerMatch === 6 && squadg.matches === 2);
  ok("results by tier: B and none are listed", p!.more!.tiers.map((t) => t.tier).join() === "none,B");
  ok("recent matches are listed, newest first", p!.more!.recentMatches.length === 4 && p!.more!.recentMatches[0].tournamentName === "=HYPERLINK(\"http://evil\")");
  const mateStats = await getMyStats("mate");
  ok("the teammate absent from match 1 played only match 2 (free view still counts the entry)", mateStats?.overall.tournaments === 1 && mateStats.more === null);

  // ---------- export ----------
  const sum = await exportMyStats("paid", "summary");
  ok("a paid player can export the summary as CSV with a header", "data" in sum && sum.data.csv.startsWith("\uFEFFGame,Mode,Rating,Tournaments") && sum.data.filename.endsWith(".csv"));
  const mat = await exportMyStats("paid", "matches");
  ok("the matches CSV has one row per match plus the header", "data" in mat && mat.data.csv.split("\r\n").filter(Boolean).length === 1 + 4);
  ok("a tournament name that looks like a formula is defused in the file", "data" in mat && mat.data.csv.includes("\"'=HYPERLINK") && !/(^|,)=HYPERLINK/m.test(mat.data.csv));
  ok("a match where only team totals were entered leaves 'Your kills' empty (unknown, not zero)", "data" in mat && mat.data.csv.includes(",6,4,,yes\r\n"));

  // ---------- the public profile shows only the basics ----------
  const pub = await getPublicBasicStats(P.paid.id);
  ok("the public numbers are tournaments, wins, top-3 and ratings per game only", pub.overall.wins === 1 && pub.games.every((g) => !("avgPlacement" in g) && !("kills" in g)));

  // ---------- rating history ----------
  await awardTournamentRatings(t1.id);
  const hist = await prisma.playerRatingChange.findMany({ where: { tournamentId: t1.id }, orderBy: { ratingAfter: "desc" } });
  ok("a rated tournament records one history row per player", hist.length === 3);
  ok("the winner went up from the 1000 baseline, the last place went down", hist[0].playerId === P.paid.id && hist[0].ratingBefore === 1000 && hist[0].ratingAfter > 1000 && hist[2].ratingAfter < 1000);
  const ratingNow = await prisma.playerGameRating.findFirst({ where: { playerId: P.paid.id, gameId: solo.id } });
  ok("the stored rating equals the last history row", ratingNow?.rating === hist[0].ratingAfter);

  // Two requests completing the same tournament at once must award ratings ONCE.
  const solo2 = await prisma.game.create({ data: { name: "Solo Race Game", isApproved: true } });
  const t4 = await prisma.tournament.create({ data: { ...base, status: "in_progress", completedAt: null, gameId: solo2.id, slug: "race", name: "Race", mode: "solo" } });
  await reg(t4.id, "paid", 1); await reg(t4.id, "free", 2); await reg(t4.id, "rival2", 3);
  const done = await Promise.all([updateTournamentStatus(t4.id, org.id, "completed"), updateTournamentStatus(t4.id, org.id, "completed"), updateTournamentStatus(t4.id, org.id, "completed")]);
  ok("of three simultaneous 'complete' requests exactly one succeeds", done.filter((d) => "data" in d).length === 1);
  const raceHist = await prisma.playerRatingChange.findMany({ where: { tournamentId: t4.id } });
  const raceRating = await prisma.playerGameRating.findFirst({ where: { playerId: P.paid.id, gameId: solo2.id } });
  ok("and ratings were awarded once (history 1000 to the stored rating, not applied twice)", raceHist.length === 3 && raceHist.find((h) => h.playerId === P.paid.id)?.ratingBefore === 1000 && raceRating?.rating === raceHist.find((h) => h.playerId === P.paid.id)?.ratingAfter);
  ok("a completed tournament can't be completed again", (await updateTournamentStatus(t4.id, org.id, "completed") as { error?: string }).error === "invalid_transition");
  const after = await getMyStats("paid");
  ok("the stats page shows the rating and its history", after!.more!.games.find((g) => g.gameId === solo.id)?.rating === ratingNow?.rating && after!.more!.ratingHistory.filter((h) => h.tournamentName === "=HYPERLINK(\"http://evil\")").length === 1);

  console.log(fails === 0 ? "\nAll checks passed." : `\n${fails} check(s) failed.`);
  await prisma.$disconnect();
  process.exit(fails === 0 ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
