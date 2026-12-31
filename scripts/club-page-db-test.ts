// The public club page against a real database: the roster shows IN-GAME names only (never a real name), players
// under 18 are listed too, the paid extras are shown only while the plan includes them, trophies and the record,
// and the owner's editor (plan check, link validation, pinning only won tournaments).
// Needs a Postgres with all migrations applied (see phase8-1-test.ts).
import { prisma } from "../lib/prisma";
import { getClubExtras, getPublicClub, updateClubExtras } from "../lib/services/club-public";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };

async function main() {
  const names = ["org", "paidowner", "freeowner", "a", "b", "kid", "noname", "outsider"];
  await prisma.user.createMany({ data: names.map((u) => ({ id: u, email: `${u}@x.com`, displayName: `Real ${u} Name` })) });
  const real = (u: string) => ({ firstName: `First${u}`, lastName: `Last${u}` });
  const P: Record<string, { id: string }> = {};
  const username: Record<string, string | null> = { a: "ace_handle", b: null, kid: "kid_handle", noname: null };
  for (const u of ["a", "b", "kid", "noname", "outsider"]) P[u] = await prisma.playerProfile.create({ data: { userId: u, ...real(u), username: username[u] ?? undefined, birthDate: new Date(u === "kid" ? "2012-06-01" : "2000-01-01") } });
  await prisma.plan.upsert({ where: { code: "club_page_test" }, update: {}, create: { code: "club_page_test", audience: "club", name: "Page test", isPaid: true, limits: { enhancedProfile: true, canSetCoach: true, maxEntriesPerGame: 5, maxGames: 5, maxPlayersPerTeam: 8, maxSubstitutesPerTeam: 2 } } });
  const org = await prisma.organizerProfile.create({ data: { userId: "org", orgName: "Org", planCode: "organizer_pro" } });
  const game = await prisma.game.create({ data: { name: "Page Game", isApproved: true, teamSizeMax: 4 } });

  const paid = await prisma.clubProfile.create({ data: { userId: "paidowner", clubName: "Paid FC", subscriptionPlanCode: "club_page_test", bannerUrl: "https://img.test/banner.png", bio: "We play to win.", socialLinks: { youtube: "https://youtube.com/@paidfc", discord: "https://evil.com/x" }, accentColor: "#1d9e75" } });
  const free = await prisma.clubProfile.create({ data: { userId: "freeowner", clubName: "Free FC", subscriptionPlanCode: "club_free", bannerUrl: "https://img.test/banner.png", bio: "Stored but hidden", socialLinks: { youtube: "https://youtube.com/@freefc" }, accentColor: "#ff0000" } });
  const team = await prisma.clubTeam.create({ data: { clubId: paid.id, gameId: game.id, name: "Paid A", rating: 1234, coachName: "Coach K" } });
  for (const u of ["a", "b", "kid", "noname"]) await prisma.clubRoster.create({ data: { clubId: paid.id, playerId: P[u].id, gameId: game.id, teamId: team.id, isCaptain: u === "a" } });

  // tournaments: Paid A won one and came 2nd in another; both completed
  const mkT = (slug: string, name: string, over: object = {}) => prisma.tournament.create({ data: { organizerId: org.id, gameId: game.id, slug, name, type: "tournament", mode: "squad", maxTeamSize: 4, maxTeams: 8, format: "points_table", entryType: "free", status: "completed", completedAt: new Date("2026-12-01"), competitiveTier: "B", ...over } });
  const t1 = await mkT("t1", "Winter Cup");
  const t2 = await mkT("t2", "Spring Cup", { completedAt: new Date("2026-12-05") });
  const t3 = await mkT("t3", "Live Cup", { status: "in_progress", completedAt: null });
  const enter = async (t: { id: string }, placement: number | null, members: { u: string; tag: string | null }[]) => {
    const te = await prisma.teamEntry.create({ data: { tournamentId: t.id, name: "Paid A", clubId: paid.id, clubTeamId: team.id, members: { create: members.map((m) => ({ playerId: P[m.u].id, inGameName: m.tag })) } } });
    return prisma.registration.create({ data: { tournamentId: t.id, teamEntryId: te.id, status: "approved", placement } });
  };
  await enter(t1, 1, [{ u: "a", tag: "OldAce" }, { u: "b", tag: "BeeTag" }]);
  await enter(t2, 2, [{ u: "a", tag: "AceTag" }]);
  await enter(t3, 1, [{ u: "a", tag: "LiveTag" }]); // the newest tournament (not completed, so no trophy): its name is the one in use now

  const club = await getPublicClub(paid.id);
  ok("an approved club has a public page", club !== null && club.name === "Paid FC");
  ok("an unknown club has none", (await getPublicClub("00000000-0000-0000-0000-000000000000")) === null);
  await prisma.clubProfile.update({ where: { id: free.id }, data: { status: "disbanded" } });
  ok("a disbanded club has none", (await getPublicClub(free.id)) === null);
  await prisma.clubProfile.update({ where: { id: free.id }, data: { status: "approved" } });

  // ---------- the roster: in-game names only ----------
  const json = JSON.stringify(club);
  ok("no real name, email or account id appears anywhere on the page", !/First(a|b|kid|noname)|Last(a|b|kid|noname)|Real [a-z]+ Name|@x\.com/.test(json) && !json.includes(P.a.id));
  const nameOf = (i: number) => club!.roster[i].name;
  ok("a player shows their NEWEST in-game name for the game", club!.roster.some((r) => r.name === "LiveTag") && !club!.roster.some((r) => r.name === "OldAce" || r.name === "AceTag"));
  ok("a player with an in-game name but no username shows the in-game name", club!.roster.some((r) => r.name === "BeeTag"));
  ok("a player with no in-game name falls back to their platform username", club!.roster.some((r) => r.name === "kid_handle"));
  ok("a player with neither shows just 'Player'", club!.roster.some((r) => r.name === "Player"));
  void nameOf;
  ok("a player under 18 is listed (parental consent exists)", club!.roster.some((r) => r.name === "kid_handle") && club!.roster.length === 4);
  ok("the captain is marked", club!.roster.find((r) => r.name === "LiveTag")?.isCaptain === true);

  // ---------- competitive part: same for every club ----------
  ok("record: 2 completed tournaments, 1 win, 2 top-3 (the live one doesn't count)", club!.record.tournaments === 2 && club!.record.wins === 1 && club!.record.podiums === 2);
  ok("trophies: only the completed win", club!.trophies.length === 1 && club!.trophies[0].name === "Winter Cup");
  ok("teams and rating per game", club!.games[0].gameName === "Page Game" && club!.games[0].totalRating === 1234 && club!.games[0].teams[0].coachName === "Coach K");

  // ---------- the paid extras ----------
  ok("a paid club shows its banner, About text and accent color", club!.enhanced && club!.banner === "https://img.test/banner.png" && club!.bio === "We play to win." && club!.accent === "#1d9e75");
  ok("only valid links are shown (a YouTube link that isn't YouTube is dropped)", club!.links.length === 1 && club!.links[0].platform === "youtube");
  const f = await getPublicClub(free.id);
  ok("a FREE club hides the extras even though they are stored", f!.enhanced === false && f!.banner === null && f!.bio === null && f!.accent === null && f!.links.length === 0);
  await prisma.clubProfile.update({ where: { id: paid.id }, data: { accentColor: "url(javascript:alert(1))" } });
  ok("a bad accent color in the database is never rendered", (await getPublicClub(paid.id))!.accent === null);
  await prisma.clubProfile.update({ where: { id: paid.id }, data: { accentColor: "#1d9e75" } });

  // ---------- the owner's editor ----------
  ok("a free club can't save extras", await (async () => { const r = await updateClubExtras(free.id, { bio: "x" }); return !r.ok && r.error === "plan_required"; })());
  ok("a free club's editor says it can't edit", (await getClubExtras(free.id))!.canEdit === false);
  ok("a paid club's editor can edit and lists its trophies", await (async () => { const e = await getClubExtras(paid.id); return e!.canEdit === true && e!.trophies.length === 1; })());
  ok("a good update is saved", (await updateClubExtras(paid.id, { bio: "New About", accentColor: "#ABCDEF", socialLinks: { twitch: "twitch.tv/paidfc", website: "https://paid.gg" } })).ok === true && (await getPublicClub(paid.id))!.bio === "New About");
  ok("the saved colour is normalised and links tidied", (await getPublicClub(paid.id))!.accent === "#abcdef" && (await getPublicClub(paid.id))!.links.map((l) => l.platform).sort().join() === "twitch,website");
  ok("a link to the wrong site is refused", await (async () => { const r = await updateClubExtras(paid.id, { socialLinks: { youtube: "https://evil.com" } }); return !r.ok && r.error === "validation"; })());
  ok("a javascript: link is refused", !(await updateClubExtras(paid.id, { socialLinks: { website: "javascript:alert(1)" } })).ok);
  ok("an over-long About is refused", !(await updateClubExtras(paid.id, { bio: "x".repeat(1001) })).ok);
  ok("you can't pin a tournament your club didn't win", await (async () => { const r = await updateClubExtras(paid.id, { pinnedTournamentIds: [t2.id] }); return !r.ok && r.error === "validation"; })());
  ok("you can pin one it won", (await updateClubExtras(paid.id, { pinnedTournamentIds: [t1.id] })).ok === true && (await getPublicClub(paid.id))!.trophies[0].pinned === true);
  ok("a lapsed plan hides the extras but keeps what was saved", await (async () => {
    await prisma.clubProfile.update({ where: { id: paid.id }, data: { planExpiresAt: new Date(Date.now() - 1000) } });
    const hidden = await getPublicClub(paid.id);
    const kept = await prisma.clubProfile.findUnique({ where: { id: paid.id } });
    await prisma.clubProfile.update({ where: { id: paid.id }, data: { planExpiresAt: null } });
    return hidden!.enhanced === false && hidden!.bio === null && kept!.bio === "New About";
  })());

  console.log(fails === 0 ? "\nAll checks passed." : `\n${fails} check(s) failed.`);
  await prisma.$disconnect();
  process.exit(fails === 0 ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
