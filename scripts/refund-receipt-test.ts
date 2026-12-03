// The payer confirms (or denies) that a refund marked as sent arrived; unanswered refunds count as received
// after a week; the notification and lists. Needs a Postgres with all migrations applied (see phase8-1-test.ts).
import { prisma } from "../lib/prisma";
import { createSeries } from "../lib/services/scrim-series";
import { createBooking, approveBooking, cancelSeriesSession, chooseForCancelled } from "../lib/services/series-booking";
import { actOnRefund } from "../lib/services/withdrawals";
import { answerRefundReceipt, acknowledgeOldRefunds, listMyRefunds, REFUND_ACK_DAYS } from "../lib/services/refund-receipt";
import { dateInZone } from "../lib/scrim-series-rules";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };
const code = (r: unknown) => (r && typeof r === "object" && "error" in r ? (r as { error: string }).error : null);
const PROOF = "https://proofs.example/receipt.png";
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const today = dateInZone(new Date(), "Asia/Karachi");

async function main() {
  ok("setting: unanswered refunds count as received after a week", REFUND_ACK_DAYS === 7);
  await prisma.user.createMany({ data: ["orgU", "p1", "p2", "stranger"].map((u) => ({ id: u, email: `${u}@x.com`, displayName: u, kycStatus: "approved" as const })) });
  const org = await prisma.organizerProfile.create({ data: { userId: "orgU", orgName: "Night Org", planCode: "organizer_pro", createdAt: new Date(Date.now() - 400 * 86400000) } });
  const prof = (u: string) => prisma.playerProfile.create({ data: { userId: u, firstName: u, lastName: "P", birthDate: new Date("2000-01-01"), planCode: "player_basic" } });
  const [pp1, pp2] = await Promise.all([prof("p1"), prof("p2")]);
  void pp1; void pp2;
  const game = await prisma.game.create({ data: { name: "Game A", isApproved: true } });
  const made = await createSeries("orgU", { gameId: game.id, mode: "solo", maxTeamSize: 1, maxTeams: 10, timezone: "Asia/Karachi", daysOfWeek: [0, 1, 2, 3, 4, 5, 6], slotTimes: ["20:00"], startDate: today, endDate: addDays(today, 30), entryType: "paid", entryFeeAmount: 5, entryFeeCurrency: "USD", paymentInstructions: "Send to Easypaisa 0300-0000000", name: "Night" });
  const series = await prisma.scrimSeries.findUniqueOrThrow({ where: { id: (made as { data: { id: string } }).data.id } });
  const S = await prisma.tournament.findMany({ where: { seriesId: series.id }, orderBy: { startAt: "asc" } });
  for (const [u, ref, ids] of [["p1", "TXN-1001", [S[0].id, S[1].id]], ["p2", "TXN-2001", [S[0].id, S[2].id]]] as const) {
    const b = await createBooking(u, series.slug, { sessionIds: [...ids], paymentProofUrl: PROOF, paymentReference: ref });
    await approveBooking("orgU", (b as { data: { bookingId: string } }).data.bookingId);
  }
  await cancelSeriesSession("orgU", S[0].id, "Server problems");
  const r1 = await prisma.registration.findFirstOrThrow({ where: { tournamentId: S[0].id, payerUserId: "p1" } });
  const r2 = await prisma.registration.findFirstOrThrow({ where: { tournamentId: S[0].id, payerUserId: "p2" } });
  await chooseForCancelled("p1", r1.id, "refund");
  await chooseForCancelled("p2", r2.id, "refund");

  // ---- before the organizer marks it sent ----
  ok("receipt: nothing to confirm before the refund is marked as sent", code(await answerRefundReceipt("p1", r1.id, true)) === "not_refunded");
  const mine0 = await listMyRefunds("p1");
  ok("my refunds: an owed refund shows with the amount actually paid and no question yet", mine0.length === 1 && mine0[0].sent === false && mine0[0].amount === 5 && mine0[0].answer === null);

  await actOnRefund(r1.id, org.id, "refunded");
  await actOnRefund(r2.id, org.id, "refunded");
  const note = await prisma.notification.findFirst({ where: { userId: "p1", type: "refund_refunded" } });
  ok("notification: the player is asked to confirm and sent to My bookings", !!note && note.body!.includes("confirm") && note.href === "/bookings");
  const mine1 = await listMyRefunds("p1");
  ok("my refunds: once sent it waits for the player's answer", mine1[0].sent === true && mine1[0].answer === null);

  // ---- answers ----
  ok("answer: only the payer can answer", code(await answerRefundReceipt("stranger", r1.id, true)) === "forbidden" && code(await answerRefundReceipt("p2", r1.id, true)) === "forbidden" && code(await answerRefundReceipt("p1", "nope", true)) === "not_found");
  ok("answer: it must be yes or no", code(await answerRefundReceipt("p1", r1.id, "maybe")) === "validation_error" && code(await answerRefundReceipt("p1", r1.id, undefined)) === "validation_error");
  const yes = await answerRefundReceipt("p1", r1.id, true);
  ok("answer yes: recorded, and the organizer is told", !code(yes) && (await prisma.registration.findUniqueOrThrow({ where: { id: r1.id } })).refundReceivedAt !== null && await prisma.notification.findFirst({ where: { userId: "orgU", title: "A player confirmed their refund" } }).then((n) => !!n));
  ok("answer: it can only be given once", code(await answerRefundReceipt("p1", r1.id, false)) === "already_answered" && code(await answerRefundReceipt("p1", r1.id, true)) === "already_answered");
  ok("my refunds: the confirmed refund shows as received", (await listMyRefunds("p1"))[0].answer === "received");

  const no = await answerRefundReceipt("p2", r2.id, false);
  const reg2 = await prisma.registration.findUniqueOrThrow({ where: { id: r2.id } });
  ok("answer no: recorded, and a dispute is opened for an admin because the event was cancelled", !code(no) && reg2.refundNotReceivedAt !== null && reg2.refundReceivedAt === null && (no as { data: { disputeOpened: boolean } }).data.disputeOpened === true && (await prisma.paymentDispute.count({ where: { registrationId: r2.id, kind: "event_not_held" } })) === 1);
  ok("answer no: the organizer is told to check and resend", await prisma.notification.findFirst({ where: { userId: "orgU", title: "A player says their refund didn't arrive" } }).then((n) => !!n && n.body!.includes("dispute")));
  ok("answer no: it can't be changed afterwards", code(await answerRefundReceipt("p2", r2.id, true)) === "already_answered");
  ok("my refunds: shows what was reported", (await listMyRefunds("p2"))[0].answer === "not_received");

  // ---- silence for a week counts as received ----
  await cancelSeriesSession("orgU", S[1].id);
  const r3 = await prisma.registration.findFirstOrThrow({ where: { tournamentId: S[1].id, payerUserId: "p1" } });
  await chooseForCancelled("p1", r3.id, "refund");
  await actOnRefund(r3.id, org.id, "refunded");
  ok("silence: a refund sent today is not touched", (await acknowledgeOldRefunds()).acknowledged === 0 && (await prisma.registration.findUniqueOrThrow({ where: { id: r3.id } })).refundReceivedAt === null);
  await prisma.registration.update({ where: { id: r3.id }, data: { refundDecidedAt: new Date(Date.now() - 8 * 86400000) } });
  const job = await acknowledgeOldRefunds();
  ok("silence: after a week with no answer it counts as received", job.acknowledged === 1 && (await prisma.registration.findUniqueOrThrow({ where: { id: r3.id } })).refundReceivedAt !== null);
  ok("silence: a refund the player reported as missing is never auto-confirmed", (await prisma.registration.findUniqueOrThrow({ where: { id: r2.id } })).refundReceivedAt === null);

  // the organizer's list shows each state
  const { listRefundsOwed } = await import("../lib/services/series-booking");
  const list = await listRefundsOwed("orgU", S[0].id);
  ok("organizer list: shows who confirmed and who says it didn't arrive", !!list && list.items.some((i) => i.receipt === "received") && list.items.some((i) => i.receipt === "not_received"));

  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  await prisma.$disconnect();
  process.exit(fails ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
