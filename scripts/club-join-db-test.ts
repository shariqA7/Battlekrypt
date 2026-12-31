// Club join links against a real database: making links, the roster limits (a game with 4 players + 2 substitutes holds
// 6 and no more), the one-club rule, link states, and two people opening the same link at the same moment.
// Needs a Postgres with all migrations applied (see phase8-1-test.ts).
import { prisma } from "../lib/prisma";
import { createJoinLink, getJoinPreview, joinOwnClub, joinViaLink, listJoinLinks, revokeJoinLink } from "../lib/services/club-join";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };
const err = (r: unknown) => (r && typeof r === "object" && "error" in r ? (r as { error: string }).error : null);

async function main() {
  const people = ["owner", "o2", ...Array.from({ length: 12 }, (_, i) => `p${i + 1}`)];
  await prisma.user.createMany({ data: people.map((u) => ({ id: u, email: `${u}@x.com`, displayName: u })) });
  const P: Record<string, { id: string }> = {};
  for (const u of people) P[u] = await prisma.playerProfile.create({ data: { userId: u, firstName: u, lastName: "x", birthDate: new Date("2000-01-01"), planCode: "player_basic" } });

  // PUBG-like game: 4 players + 2 substitutes. A plan roomy enough that only the GAME's limit decides.
  const pubg = await prisma.game.create({ data: { name: "PUBG-like", isApproved: true, teamSizeMin: 1, teamSizeMax: 4, maxSubstitutes: 2 } });
  const chess = await prisma.game.create({ data: { name: "Chess-like", isApproved: true } });
  await prisma.plan.upsert({
    where: { code: "club_join_test" },
    update: {},
    create: { code: "club_join_test", audience: "club", name: "Join test", isPaid: true, limits: { maxEntriesPerGame: 10, maxGames: 10, maxPlayersPerTeam: 10, maxSubstitutesPerTeam: 10, canSetCoach: true, enhancedProfile: true } },
  });
  const club = await prisma.clubProfile.create({ data: { userId: "owner", clubName: "Falcons", subscriptionPlanCode: "club_join_test" } });
  const club2 = await prisma.clubProfile.create({ data: { userId: "o2", clubName: "Hawks", subscriptionPlanCode: "club_join_test" } });
  const team = await prisma.clubTeam.create({ data: { clubId: club.id, gameId: pubg.id, name: "Falcons A" } });
  const team2 = await prisma.clubTeam.create({ data: { clubId: club2.id, gameId: pubg.id, name: "Hawks A" } });
  const rosterCount = (clubId: string, role?: "player" | "substitute") => prisma.clubRoster.count({ where: { clubId, teamId: team.id, ...(role ? { role } : {}) } });

  // ---------- making links ----------
  ok("a link needs a team or a game", err(await createJoinLink(club, {})) === "validation_error");
  ok("a team that isn't the club's is refused", err(await createJoinLink(club, { teamId: team2.id })) === "team_not_found");
  ok("a substitute link needs a team", err(await createJoinLink(club, { gameId: pubg.id, role: "substitute" })) === "substitute_needs_team");
  ok("0 days or 0 uses are refused", err(await createJoinLink(club, { teamId: team.id, expiresInDays: 0 })) === "validation_error" && err(await createJoinLink(club, { teamId: team.id, maxUses: 0 })) === "validation_error");
  const mkPlayer = await createJoinLink(club, { teamId: team.id, role: "player", maxUses: 20 });
  const mkSub = await createJoinLink(club, { teamId: team.id, role: "substitute", maxUses: 20 });
  ok("a player link and a substitute link are made", "data" in mkPlayer && "data" in mkSub && mkPlayer.data.code.length === 22);
  const codeP = (mkPlayer as { data: { code: string } }).data.code;
  const codeS = (mkSub as { data: { code: string } }).data.code;

  // ---------- what the page shows ----------
  const pv = await getJoinPreview(codeP, P.p1.id);
  ok("the preview names the club, game and team", pv?.state === "ok" && pv.club.name === "Falcons" && pv.gameName === "PUBG-like" && pv.teamName === "Falcons A");
  ok("an unknown code is not found", (await getJoinPreview("x".repeat(22))) === null && (await getJoinPreview("nonsense")) === null);
  ok("the preview never exposes who is on the roster", !JSON.stringify(pv).includes("p1@") && !("roster" in (pv as object)));

  // ---------- joining: the roster limits ----------
  for (const u of ["p1", "p2", "p3", "p4"]) ok(`${u} joins as one of the 4 players`, err(await joinViaLink(codeP, P[u].id, false)) === null);
  ok("the roster has 4 players", (await rosterCount(club.id, "player")) === 4);
  ok("a 5th PLAYER is refused (the game holds 4)", err(await joinViaLink(codeP, P.p5.id, false)) !== null && (await rosterCount(club.id, "player")) === 4);
  const links = await listJoinLinks(club.id);
  ok("a refused join doesn't use up the link", links.find((l) => l.code === codeP)?.uses === 4);
  ok("a 5th person can still join as a SUBSTITUTE through the substitute link", err(await joinViaLink(codeS, P.p5.id, false)) === null);
  ok("and a 6th", err(await joinViaLink(codeS, P.p6.id, false)) === null);
  ok("a 7th (3rd substitute) is refused: 6 is the most", err(await joinViaLink(codeS, P.p7.id, false)) !== null && (await rosterCount(club.id)) === 6);
  ok("the 7th person is not on any roster", (await prisma.clubRoster.count({ where: { playerId: P.p7.id } })) === 0);
  ok("joining twice is refused", err(await joinViaLink(codeP, P.p1.id, false)) === "already_on_roster");

  // ---------- one club per person ----------
  const hawksLink = await createJoinLink(club2, { teamId: team2.id });
  const codeH = (hawksLink as { data: { code: string } }).data.code;
  ok("a player already in another club must confirm before moving", err(await joinViaLink(codeH, P.p1.id, false)) === "would_leave_club");
  ok("nothing changed without the confirmation", (await prisma.clubRoster.count({ where: { playerId: P.p1.id, clubId: club.id } })) === 1);
  ok("with the confirmation they move", err(await joinViaLink(codeH, P.p1.id, true)) === null && (await prisma.clubRoster.count({ where: { playerId: P.p1.id, clubId: club2.id } })) === 1 && (await prisma.clubRoster.count({ where: { playerId: P.p1.id, clubId: club.id } })) === 0);
  ok("the preview tells a player which club they'd leave", (await getJoinPreview(codeP, P.p1.id))?.currentClubName === "Hawks");

  // ---------- link states ----------
  const shortLink = await createJoinLink(club2, { teamId: team2.id, maxUses: 1 });
  const codeShort = (shortLink as { data: { code: string } }).data.code;
  ok("a one-use link works once", err(await joinViaLink(codeShort, P.p8.id, false)) === null);
  ok("then it is used up", err(await joinViaLink(codeShort, P.p9.id, false)) === "link_used_up" && (await getJoinPreview(codeShort))?.state === "used_up");
  const revLink = await createJoinLink(club2, { teamId: team2.id });
  await revokeJoinLink(club2.id, (revLink as { data: { id: string } }).data.id);
  ok("a switched-off link can't be used", err(await joinViaLink((revLink as { data: { code: string } }).data.code, P.p9.id, false)) === "link_revoked");
  ok("another club can't switch off your link", err(await revokeJoinLink(club2.id, (mkPlayer as { data: { id: string } }).data.id)) === "not_found");
  const oldLink = await createJoinLink(club2, { teamId: team2.id });
  await prisma.clubJoinLink.update({ where: { code: (oldLink as { data: { code: string } }).data.code }, data: { expiresAt: new Date(Date.now() - 1000) } });
  ok("an expired link can't be used", err(await joinViaLink((oldLink as { data: { code: string } }).data.code, P.p9.id, false)) === "link_expired");
  await prisma.clubProfile.update({ where: { id: club2.id }, data: { status: "disbanded" } });
  ok("a disbanded club's link doesn't work", (await getJoinPreview(codeH))?.state === "club_inactive" && err(await joinViaLink(codeH, P.p9.id, false)) !== null);
  await prisma.clubProfile.update({ where: { id: club2.id }, data: { status: "approved" } });

  // ---------- active link cap ----------
  let made = 0;
  for (let i = 0; i < 12; i++) if ("data" in (await createJoinLink(club2, { teamId: team2.id }))) made++;
  ok("a club can have at most 10 active links", made <= 10 && err(await createJoinLink(club2, { teamId: team2.id })) === "too_many_links");

  // ---------- two people, one last spot ----------
  const team3 = await prisma.clubTeam.create({ data: { clubId: club.id, gameId: pubg.id, name: "Falcons B" } });
  for (const u of ["p10", "p11", "p12"]) await prisma.clubRoster.create({ data: { clubId: club.id, playerId: P[u].id, gameId: pubg.id, teamId: team3.id } }).catch(() => undefined);
  // p10-p12 may already be on a roster elsewhere in other tests; use fresh players for the race instead
  const racers = await Promise.all(Array.from({ length: 6 }, async (_, i) => {
    const id = `racer${i}`;
    await prisma.user.create({ data: { id, email: `${id}@x.com`, displayName: id } });
    return prisma.playerProfile.create({ data: { userId: id, firstName: id, lastName: "x", birthDate: new Date("2000-01-01"), planCode: "player_basic" } });
  }));
  await prisma.clubRoster.deleteMany({ where: { teamId: team3.id } });
  for (let i = 0; i < 3; i++) {
    const id = `seed${i}`;
    await prisma.user.create({ data: { id, email: `${id}@x.com`, displayName: id } });
    const pp = await prisma.playerProfile.create({ data: { userId: id, firstName: id, lastName: "x", birthDate: new Date("2000-01-01"), planCode: "player_basic" } });
    await prisma.clubRoster.create({ data: { clubId: club.id, playerId: pp.id, gameId: pubg.id, teamId: team3.id } });
  }
  const raceLink = await createJoinLink(club, { teamId: team3.id, maxUses: 20 });
  const codeRace = (raceLink as { data: { code: string } }).data.code;
  const results = await Promise.all(racers.map((r) => joinViaLink(codeRace, r.id, false)));
  const won = results.filter((r) => err(r) === null).length;
  ok("6 people open the same link at once with ONE player place left: exactly one gets it", won === 1);
  ok("the team ends with exactly 4 players, never 5", (await prisma.clubRoster.count({ where: { teamId: team3.id, role: "player" } })) === 4);

  // ---------- the owner plays too ----------
  ok("the owner can put themselves on their own team", err(await joinOwnClub(club, P.owner.id, { teamId: (await prisma.clubTeam.create({ data: { clubId: club.id, gameId: pubg.id, name: "Falcons C" } })).id })) === null);
  ok("and not twice", err(await joinOwnClub(club, P.owner.id, { teamId: team.id })) === "already_on_roster");
  ok("a solo-game spot needs no team", err(await joinOwnClub(club2, P.o2.id, { gameId: chess.id })) === null);

  console.log(fails === 0 ? "\nAll checks passed." : `\n${fails} check(s) failed.`);
  await prisma.$disconnect();
  process.exit(fails === 0 ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
