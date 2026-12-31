// Stage slots end to end, against a real database: setting up a sale, buying (direct entry and comeback, solo and
// club-team games), the rules that stop a purchase, approval, rejection and refunds, seat counts, and privacy.
// Needs a Postgres with all migrations applied (see phase8-1-test.ts).
import { prisma } from "../lib/prisma";
import { getTournamentCapacity } from "../lib/services/tournaments";
import { approveStageSlotPurchase, actOnSlotRefund, getStageSlotOffer, listStageSlotPurchases, purchaseStageSlot, rejectStageSlotPurchase, setStageSlots } from "../lib/services/stage-slots";
import { listRefunds } from "../lib/services/withdrawals";
import { answerSlotRefundReceipt } from "../lib/services/refund-receipt";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };
const err = (r: unknown) => (r && typeof r === "object" && "error" in r ? (r as { error: string }).error : null);
let txn = 100000;
const pay = (userId: string) => ({ payerUserId: userId, paymentProofUrl: `https://proofs.test/${userId}-${txn}.png`, paymentReference: `TXN${txn++}ABC` });

async function main() {
  const names = ["org", "pa", "pb", "pc", "pd", "cowner", "m1", "m2", "m3", "other", "outsider"];
  await prisma.user.createMany({ data: names.map((u) => ({ id: u, email: `${u}@x.com`, displayName: u })) });
  const mk = (u: string) => prisma.playerProfile.create({ data: { userId: u, firstName: u, lastName: "x", birthDate: new Date("2000-01-01"), planCode: "player_basic" } });
  const P: Record<string, { id: string }> = {};
  for (const u of names.filter((n) => n !== "org")) P[u] = await mk(u);
  const org = await prisma.organizerProfile.create({ data: { userId: "org", orgName: "Org", planCode: "organizer_pro" } });
  const solo = await prisma.game.create({ data: { name: "Solo Game", isApproved: true } });
  const squad = await prisma.game.create({ data: { name: "Squad Game", isApproved: true, teamSizeMin: 1, teamSizeMax: 4, maxSubstitutes: 2 } });

  const base = { organizerId: org.id, type: "tournament" as const, entryType: "free" as const, maxTeams: 8, format: "points_table" as const, status: "registration_open" as const };
  const t = await prisma.tournament.create({ data: { ...base, gameId: solo.id, slug: "solo-cup", name: "Solo Cup", mode: "solo", maxTeamSize: 1 } });
  const q = await prisma.stage.create({ data: { tournamentId: t.id, name: "Qualifiers", order: 1, status: "completed" } });
  const sf = await prisma.stage.create({ data: { tournamentId: t.id, name: "Semis", order: 2, status: "upcoming", startAt: new Date(Date.now() + 5 * 86400_000) } });
  const fin = await prisma.stage.create({ data: { tournamentId: t.id, name: "Finals", order: 3, status: "upcoming", startAt: new Date(Date.now() + 9 * 86400_000) } });

  // ---------- setting up a sale ----------
  const cfg = { slotCount: 2, slotCurrency: "USD", directPriceAmount: 50, comebackPriceAmount: 30 };
  ok("a stage that already finished can't be changed", err(await setStageSlots(q.id, org.id, cfg)) === "closed");
  const tFirst = await prisma.tournament.create({ data: { ...base, gameId: solo.id, slug: "first-stage", name: "First Stage", mode: "solo", maxTeamSize: 1 } });
  const firstUpcoming = await prisma.stage.create({ data: { tournamentId: tFirst.id, name: "Open qualifiers", order: 1, startAt: new Date(Date.now() + 5 * 86400_000) } });
  await prisma.stage.create({ data: { tournamentId: tFirst.id, name: "Finals", order: 2, startAt: new Date(Date.now() + 9 * 86400_000) } });
  ok("the first stage can't sell slots (it is the normal registration)", err(await setStageSlots(firstUpcoming.id, org.id, cfg)) === "first_stage");
  ok("only the organizer of the tournament may set it up", err(await setStageSlots(sf.id, "someone-else", cfg)) === "forbidden");
  ok("a price without a slot count is refused", err(await setStageSlots(sf.id, org.id, { slotCount: null, slotCurrency: "USD", directPriceAmount: 50 })) === "validation");
  ok("a cutoff after the stage starts is refused", err(await setStageSlots(sf.id, org.id, { ...cfg, slotSalesCloseAt: new Date(Date.now() + 20 * 86400_000) })) === "validation");
  ok("a good setup is accepted", err(await setStageSlots(sf.id, org.id, cfg)) === null);
  ok("a second stage can sell at its own price", err(await setStageSlots(fin.id, org.id, { slotCount: 1, slotCurrency: "USD", directPriceAmount: 80, comebackPriceAmount: null })) === null);

  const sTier = await prisma.tournament.create({ data: { ...base, gameId: solo.id, slug: "s-tier", name: "S Tier", mode: "solo", maxTeamSize: 1, competitiveTier: "S" } });
  await prisma.stage.create({ data: { tournamentId: sTier.id, name: "Q", order: 1 } });
  const sTierFinal = await prisma.stage.create({ data: { tournamentId: sTier.id, name: "F", order: 2, startAt: new Date(Date.now() + 9 * 86400_000) } });
  ok("S tier events can't sell slots", err(await setStageSlots(sTierFinal.id, org.id, cfg)) === "tier_no_slots");
  await prisma.tournament.update({ where: { id: sTier.id }, data: { competitiveTier: "National" } });
  ok("National tier events can't either", err(await setStageSlots(sTierFinal.id, org.id, cfg)) === "tier_no_slots");

  // ---------- what the public sees ----------
  const pub = (await getStageSlotOffer(sf.id)) as { selling: boolean; remaining?: number; open?: boolean } | null;
  ok("the public offer shows the slots left", pub?.selling === true && pub.remaining === 2 && pub.open === true);
  ok("a stage that isn't selling says so", ((await getStageSlotOffer(q.id)) as { selling: boolean }).selling === false);

  // ---------- who is what ----------
  // pb entered normally and was knocked out in the (completed) qualifiers. pc entered too and is also out. pa never entered.
  const regB = await prisma.registration.create({ data: { tournamentId: t.id, playerId: P.pb.id, status: "approved", approvedAt: new Date() } });
  const regC = await prisma.registration.create({ data: { tournamentId: t.id, playerId: P.pc.id, status: "pending" } });
  const offerA = (await getStageSlotOffer(sf.id, P.pa.id)) as { canBuy?: boolean; kind?: string; price?: number };
  ok("a player who never entered is offered a DIRECT slot at the direct price", offerA.canBuy === true && offerA.kind === "direct" && offerA.price === 50);
  const offerB = (await getStageSlotOffer(sf.id, P.pb.id)) as { canBuy?: boolean; kind?: string; price?: number };
  ok("a knocked-out player is offered a COMEBACK at the comeback price", offerB.canBuy === true && offerB.kind === "comeback" && offerB.price === 30);
  const offerC = (await getStageSlotOffer(sf.id, P.pc.id)) as { canBuy?: boolean; reason?: string };
  ok("a player whose entry isn't approved yet can't buy", offerC.canBuy === false && offerC.reason === "pending_approval");
  ok("the final (direct only) offers no comeback price", (await getStageSlotOffer(fin.id, P.pb.id) as { canBuy?: boolean }).canBuy === false);

  // ---------- buying ----------
  ok("a purchase needs a transaction ID", err(await purchaseStageSlot({ stageId: sf.id, playerId: P.pa.id, payerUserId: "pa", paymentProofUrl: "https://proofs.test/x.png", paymentReference: "1" })) === "payment_reference_required");
  const buyA = await purchaseStageSlot({ stageId: sf.id, playerId: P.pa.id, ...pay("pa") });
  ok("a direct purchase is accepted as pending", "data" in buyA && buyA.data.kind === "direct" && buyA.data.status === "pending");
  ok("the same player can't buy the same stage twice", err(await purchaseStageSlot({ stageId: sf.id, playerId: P.pa.id, ...pay("pa") })) === "already_bought");
  const buyB = await purchaseStageSlot({ stageId: sf.id, playerId: P.pb.id, ...pay("pb") });
  ok("a comeback purchase is accepted", "data" in buyB && buyB.data.kind === "comeback");
  ok("the stage is now sold out", err(await purchaseStageSlot({ stageId: sf.id, playerId: P.pd.id, ...pay("pd") })) === "sold_out");
  ok("remaining slots drop to zero", ((await getStageSlotOffer(sf.id)) as { remaining: number }).remaining === 0);
  ok("prices and currency lock once someone has bought", err(await setStageSlots(sf.id, org.id, { ...cfg, directPriceAmount: 99 })) === "slots_locked");
  ok("the count can't drop below what is sold", err(await setStageSlots(sf.id, org.id, { ...cfg, slotCount: 1 })) === "slots_locked");
  ok("more slots can still be added", err(await setStageSlots(sf.id, org.id, { ...cfg, slotCount: 3 })) === null);

  // a closed sale
  const closed = await prisma.stage.create({ data: { tournamentId: t.id, name: "Closed", order: 4, startAt: new Date(Date.now() + 9 * 86400_000), slotCount: 1, slotCurrency: "USD", directPriceAmount: 5, slotSalesCloseAt: new Date(Date.now() - 1000) } });
  ok("after the cutoff nobody can buy", err(await purchaseStageSlot({ stageId: closed.id, playerId: P.pd.id, ...pay("pd") })) === "sales_closed");

  // ---------- the organizer sees and decides ----------
  const list = await listStageSlotPurchases(t.id, org.id);
  ok("the organizer sees both purchases", "data" in list && list.data.length === 2);
  ok("another organizer can't see them", err(await listStageSlotPurchases(t.id, "someone-else")) === "forbidden");

  const idA = (buyA as { data: { id: string } }).data.id;
  const idB = (buyB as { data: { id: string } }).data.id;
  ok("only the tournament's organizer can approve", err(await approveStageSlotPurchase(idA, "someone-else")) === "forbidden");
  const before = await getTournamentCapacity(t.id);
  const apA = await approveStageSlotPurchase(idA, org.id);
  ok("approving a direct purchase creates a registration", "data" in apA);
  const regA = await prisma.registration.findFirst({ where: { tournamentId: t.id, playerId: P.pa.id } });
  ok("that registration is approved, paid and flagged as bought into a stage", regA?.status === "approved" && regA.paymentStatus === "paid" && regA.fromStageSlot === true);
  ok("and the player is in the Semis stage only", (await prisma.stageEntry.findMany({ where: { registrationId: regA!.id } })).map((e) => e.stageId).join() === sf.id);
  const after = await getTournamentCapacity(t.id);
  ok("a direct entry takes NO seat in the tournament's own pool", before!.filled === after!.filled);
  ok("approving twice is refused", err(await approveStageSlotPurchase(idA, org.id)) === "already_decided");

  const apB = await approveStageSlotPurchase(idB, org.id);
  ok("approving a comeback keeps the original registration and adds the stage", "data" in apB && (apB as { data: { registrationId: string } }).data.registrationId === regB.id && (await prisma.stageEntry.count({ where: { registrationId: regB.id, stageId: sf.id } })) === 1);

  // ---------- rejection and refunds ----------
  const buyD = await purchaseStageSlot({ stageId: sf.id, playerId: P.pd.id, ...pay("pd") });
  const idD = (buyD as { data: { id: string } }).data.id;
  const rej = await rejectStageSlotPurchase(idD, org.id, "Wrong amount");
  ok("rejecting works and marks the money as owed", "data" in rej && (await prisma.stageSlotPurchase.findUnique({ where: { id: idD } }))?.refundStatus === "owed");
  ok("a rejected purchase frees its slot", ((await getStageSlotOffer(sf.id)) as { remaining: number }).remaining === 1);
  const refunds = await listRefunds(t.id, org.id);
  ok("the rejected slot shows in the organizer's refunds list", "rows" in refunds && refunds.rows.some((r) => r.id === idD && r.source === "slot" && r.refundStatus === "owed"));
  ok("the buyer can't confirm receipt before it is sent", err(await answerSlotRefundReceipt("pd", idD, true)) === "not_refunded");
  ok("the organizer marks it sent", err(await actOnSlotRefund(idD, org.id, "refunded")) === null);
  ok("only the buyer can answer", err(await answerSlotRefundReceipt("pc", idD, true)) === "forbidden");
  ok("the buyer confirms it arrived", err(await answerSlotRefundReceipt("pd", idD, true)) === null);
  ok("answering twice is refused", err(await answerSlotRefundReceipt("pd", idD, false)) === "already_answered");
  ok("a refund can't be started on a purchase that wasn't rejected", err(await actOnSlotRefund(idA, org.id, "owe")) === "not_allowed");

  // ---------- privacy ----------
  const publicShape = JSON.stringify(await getStageSlotOffer(sf.id, P.pc.id));
  ok("the offer shown to anyone never names a buyer", !/"pa"|"pb"|pa@x|pb@x|playerId|payerUserId|Semis.*buyer/.test(publicShape));

  // ---------- team games (club teams) ----------
  const tt = await prisma.tournament.create({ data: { ...base, gameId: squad.id, slug: "squad-cup", name: "Squad Cup", mode: "squad", maxTeamSize: 4 } });
  const tq = await prisma.stage.create({ data: { tournamentId: tt.id, name: "Qualifiers", order: 1, status: "completed" } });
  const tf = await prisma.stage.create({ data: { tournamentId: tt.id, name: "Finals", order: 2, startAt: new Date(Date.now() + 9 * 86400_000) } });
  void tq;
  ok("a squad event can sell direct slots", err(await setStageSlots(tf.id, org.id, { slotCount: 3, slotCurrency: "USD", directPriceAmount: 120, comebackPriceAmount: 60 })) === null);

  const club = await prisma.clubProfile.create({ data: { userId: "cowner", clubName: "Falcons", subscriptionPlanCode: "club_pro" } });
  const club2 = await prisma.clubProfile.create({ data: { userId: "other", clubName: "Hawks", subscriptionPlanCode: "club_pro" } });
  const teamA = await prisma.clubTeam.create({ data: { clubId: club.id, gameId: squad.id, name: "Falcons A" } });
  const teamB = await prisma.clubTeam.create({ data: { clubId: club.id, gameId: squad.id, name: "Falcons B" } });
  void club2;
  for (const [u, team] of [["m1", teamA], ["m2", teamA], ["m3", teamB]] as const) {
    await prisma.clubRoster.create({ data: { clubId: club.id, playerId: P[u].id, gameId: squad.id, teamId: team.id } });
  }
  const sq = { stageId: tf.id, clubTeamId: teamA.id, memberPlayerIds: [P.m1.id, P.m2.id] };
  ok("a team purchase needs a club team", err(await purchaseStageSlot({ stageId: tf.id, playerId: P.m1.id, ...pay("m1") })) === "club_required");
  ok("someone who isn't in the club can't buy for its team", err(await purchaseStageSlot({ ...sq, playerId: P.outsider.id, ...pay("outsider") })) === "not_authorized");
  ok("a player from the club's OTHER team can't buy for this one", err(await purchaseStageSlot({ ...sq, playerId: P.m3.id, ...pay("m3") })) === "not_authorized");
  ok("players who aren't on the team can't be listed", err(await purchaseStageSlot({ ...sq, memberPlayerIds: [P.m1.id, P.m3.id], playerId: P.m1.id, ...pay("m1") })) === "member_not_on_team");
  ok("at least one player must be chosen", err(await purchaseStageSlot({ ...sq, memberPlayerIds: [], playerId: P.m1.id, ...pay("m1") })) === "too_few_members");
  const tbuy = await purchaseStageSlot({ ...sq, playerId: P.m1.id, ...pay("m1") });
  ok("a teammate can buy a direct slot for the team", "data" in tbuy && tbuy.data.kind === "direct");
  ok("the same team can't buy twice", err(await purchaseStageSlot({ ...sq, playerId: P.m2.id, ...pay("m2") })) === "already_bought");
  const tid = (tbuy as { data: { id: string } }).data.id;
  ok("the organizer approves it", err(await approveStageSlotPurchase(tid, org.id)) === null);
  const teamReg = await prisma.registration.findFirst({ where: { tournamentId: tt.id, fromStageSlot: true }, include: { teamEntry: { include: { members: true } } } });
  ok("a club team entry was created with the chosen players and the club's tag", teamReg?.teamEntry?.clubId === club.id && teamReg.teamEntry.clubTeamId === teamA.id && teamReg.teamEntry.members.length === 2);
  ok("the team is in the Finals and takes no pool seat", (await prisma.stageEntry.count({ where: { registrationId: teamReg!.id, stageId: tf.id } })) === 1 && (await getTournamentCapacity(tt.id))!.filled === 0);
  const tbuy2 = await purchaseStageSlot({ stageId: tf.id, clubTeamId: teamB.id, memberPlayerIds: [P.m3.id], playerId: P.m3.id, ...pay("m3") });
  ok("a second team of the same club can buy its own slot", "data" in tbuy2 && tbuy2.data.kind === "direct");
  ok("the club owner (not on a team) may buy for any of the club's teams", err(await purchaseStageSlot({ stageId: tf.id, clubTeamId: teamB.id, memberPlayerIds: [P.m3.id], playerId: P.cowner.id, ...pay("cowner") })) === "already_bought");

  // a comeback for a club team: it entered normally and was knocked out
  const tt2 = await prisma.tournament.create({ data: { ...base, gameId: squad.id, slug: "squad-cup-2", name: "Squad Cup 2", mode: "squad", maxTeamSize: 4 } });
  await prisma.stage.create({ data: { tournamentId: tt2.id, name: "Qualifiers", order: 1, status: "completed" } });
  const tf2 = await prisma.stage.create({ data: { tournamentId: tt2.id, name: "Finals", order: 2, startAt: new Date(Date.now() + 9 * 86400_000) } });
  await setStageSlots(tf2.id, org.id, { slotCount: 2, slotCurrency: "USD", directPriceAmount: 120, comebackPriceAmount: 60 });
  const entry = await prisma.teamEntry.create({ data: { tournamentId: tt2.id, name: "Falcons A", clubId: club.id, clubTeamId: teamA.id, members: { create: [{ playerId: P.m1.id }, { playerId: P.m2.id }] } } });
  const regTeam = await prisma.registration.create({ data: { tournamentId: tt2.id, teamEntryId: entry.id, status: "approved", approvedAt: new Date() } });
  const offerTeam = (await getStageSlotOffer(tf2.id, P.m2.id, teamA.id)) as { kind?: string; price?: number; canBuy?: boolean };
  ok("an eliminated club team is offered a comeback at the comeback price", offerTeam.canBuy === true && offerTeam.kind === "comeback" && offerTeam.price === 60);
  const cb = await purchaseStageSlot({ stageId: tf2.id, clubTeamId: teamA.id, playerId: P.m2.id, ...pay("m2") });
  ok("a teammate buys the comeback", "data" in cb && cb.data.kind === "comeback");
  ok("approving adds the finals entry to the SAME registration", err(await approveStageSlotPurchase((cb as { data: { id: string } }).data.id, org.id)) === null && (await prisma.stageEntry.count({ where: { registrationId: regTeam.id, stageId: tf2.id } })) === 1 && (await prisma.registration.count({ where: { tournamentId: tt2.id } })) === 1);

  console.log(fails === 0 ? "\nAll checks passed." : `\n${fails} check(s) failed.`);
  await prisma.$disconnect();
  process.exit(fails === 0 ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
