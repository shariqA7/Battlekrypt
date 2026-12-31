// Monthly donation pledges against a real database: starting one, the monthly reminders, pausing when ignored,
// paying a month, what an admin approval or rejection does to the pledge, limits, and the admin screen's numbers.
// Needs a Postgres with all migrations applied (see phase8-1-test.ts).
import { prisma } from "../lib/prisma";
import { createDonation, reviewDonation } from "../lib/services/donations";
import { adminCancelPledge, getMonthlySupporters, getPledgeSummary, listMyPledges, listPledgesAdmin, runPledgeReminders, updatePledge } from "../lib/services/donation-pledges";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };
const err = (r: unknown) => (r && typeof r === "object" && "error" in r ? (r as { error: string }).error : null);
let n = 500000;
const gift = (userId: string, extra: object = {}) => ({ userId, amount: 500, currency: "PKR", proofUrl: `https://proofs.test/${userId}-${n}.png`, reference: `TXN${n++}XYZ`, ...extra });
const DAY = 86_400_000;

async function main() {
  const users = ["admin", "d1", "d2", "d3", "d4", "stranger"];
  await prisma.user.createMany({ data: users.map((u) => ({ id: u, email: `${u}@x.com`, displayName: u, isAdmin: u === "admin" })) });
  const review = (id: string, approve: boolean) => reviewDonation({ adminId: "admin", donationId: id, approve, note: approve ? undefined : "Payment not found" });

  // ---------- starting a monthly gift ----------
  const first = await createDonation({ ...gift("d1"), recurring: true });
  ok("a gift with 'repeat monthly' is accepted", "data" in first);
  const firstId = (first as { data: { id: string } }).data.id;
  const pledge = await prisma.donationPledge.findFirst({ where: { userId: "d1" } });
  ok("a pledge is created for the same amount and currency", pledge?.status === "active" && Number(pledge.amount) === 500 && pledge.currency === "PKR");
  ok("the pledge is next due about a month after the first gift", !!pledge && Math.abs(pledge.nextDueAt.getTime() - Date.now() - 30 * DAY) < 3 * DAY);
  ok("the first gift is linked to the pledge", (await prisma.donation.findUnique({ where: { id: firstId } }))?.pledgeId === pledge!.id);
  ok("a one-off gift creates no pledge", "data" in (await createDonation(gift("d2"))) && (await prisma.donationPledge.count({ where: { userId: "d2" } })) === 0);

  // ---------- the first gift is approved ----------
  const due0 = pledge!.nextDueAt.getTime();
  ok("an admin approves the first gift", err(await review(firstId, true)) === null);
  const afterFirst = await prisma.donationPledge.findUnique({ where: { id: pledge!.id } });
  ok("approving the FIRST gift doesn't push the due date a second month", afterFirst!.nextDueAt.getTime() === due0 && afterFirst!.status === "active");

  // ---------- reminders ----------
  const dueAt = pledge!.nextDueAt;
  const at = (days: number) => new Date(dueAt.getTime() + days * DAY);
  ok("nothing is sent before it is due", (await runPledgeReminders(new Date(dueAt.getTime() - DAY))).reminded === 0);
  ok("a reminder goes out when it falls due", (await runPledgeReminders(at(0.1))).reminded === 1);
  ok("the donor gets a notification linking to the pledge", (await prisma.notification.count({ where: { userId: "d1", type: "donation_pledge", href: `/donate?pledge=${pledge!.id}` } })) === 1);
  ok("running the job again straight away sends nothing (no double reminders)", (await runPledgeReminders(at(0.2))).reminded === 0);
  ok("a second reminder after 3 days", (await runPledgeReminders(at(3.5))).reminded === 1);
  ok("a third reminder after another 3 days", (await runPledgeReminders(at(7))).reminded === 1);
  ok("still no reply: a fourth is not sent", (await runPledgeReminders(at(8))).reminded === 0);
  const paused = await runPledgeReminders(at(10.5));
  ok("after the third reminder goes unanswered the pledge is PAUSED", paused.paused === 1 && (await prisma.donationPledge.findUnique({ where: { id: pledge!.id } }))?.status === "paused");
  ok("and the donor is told", (await prisma.notification.count({ where: { userId: "d1", title: "Your monthly gift is paused" } })) === 1);
  ok("a paused pledge gets no more reminders", (await runPledgeReminders(at(30))).reminded === 0);

  // ---------- coming back and paying a month ----------
  ok("a stranger can't pay on someone else's pledge", err(await createDonation({ ...gift("stranger"), pledgeId: pledge!.id })) === "not_found");
  const month2 = await createDonation({ ...gift("d1", { amount: 1, currency: "USD" }), pledgeId: pledge!.id });
  ok("a paused donor can still pay this month's gift", "data" in month2);
  const m2 = await prisma.donation.findUnique({ where: { id: (month2 as { data: { id: string } }).data.id } });
  ok("the amount and currency come from the pledge, not from the request", Number(m2!.amount) === 500 && m2!.currency === "PKR" && m2!.pledgeId === pledge!.id);
  ok("only one payment waits for approval at a time", err(await createDonation({ ...gift("d1"), pledgeId: pledge!.id })) === "validation_error");
  const listed = await listMyPledges("d1");
  ok("the donor's list says a gift is waiting for approval", listed.length === 1 && listed[0].waitingApproval === true);
  ok("reminders stop while a payment waits for approval", (await runPledgeReminders(at(40))).reminded === 0);
  ok("an admin approves the month", err(await review((month2 as { data: { id: string } }).data.id, true)) === null);
  const resumed = await prisma.donationPledge.findUnique({ where: { id: pledge!.id } });
  ok("paying resumes the pledge and resets the reminders", resumed!.status === "active" && resumed!.remindersSent === 0 && resumed!.lastRemindedAt === null);
  ok("the next gift is a month after the one that was due (paying early or late never puts it in the past)", resumed!.nextDueAt.getTime() > Date.now() && Math.abs(resumed!.nextDueAt.getTime() - (due0 + 30 * DAY)) < 3 * DAY);

  // ---------- rejection ----------
  const bad = await createDonation({ ...gift("d3"), recurring: true });
  const badPledge = await prisma.donationPledge.findFirst({ where: { userId: "d3" } });
  ok("a rejected FIRST gift closes the pledge", err(await review((bad as { data: { id: string } }).data.id, false)) === null && (await prisma.donationPledge.findUnique({ where: { id: badPledge!.id } }))?.status === "cancelled");
  const m3 = await createDonation({ ...gift("d1"), pledgeId: pledge!.id });
  ok("a rejected LATER month leaves the pledge running", err(await review((m3 as { data: { id: string } }).data.id, false)) === null && (await prisma.donationPledge.findUnique({ where: { id: pledge!.id } }))?.status === "active");

  // ---------- managing a pledge ----------
  ok("the donor changes the amount", err(await updatePledge("d1", pledge!.id, "amount", 750)) === null && Number((await prisma.donationPledge.findUnique({ where: { id: pledge!.id } }))!.amount) === 750);
  ok("a bad amount is refused", err(await updatePledge("d1", pledge!.id, "amount", -5)) === "validation_error" && err(await updatePledge("d1", pledge!.id, "amount", 1.234)) === "validation_error");
  const m4 = await createDonation({ ...gift("d1"), pledgeId: pledge!.id });
  ok("the next payment uses the new amount", Number((await prisma.donation.findUnique({ where: { id: (m4 as { data: { id: string } }).data.id } }))!.amount) === 750);
  ok("someone else can't pause it", err(await updatePledge("stranger", pledge!.id, "pause")) === "not_found");
  ok("the donor pauses and resumes", err(await updatePledge("d1", pledge!.id, "pause")) === null && err(await updatePledge("d1", pledge!.id, "resume")) === null);

  // ---------- limits ----------
  for (let i = 0; i < 4; i++) await createDonation({ ...gift("d4"), recurring: true }).catch(() => undefined);
  const fifth = await createDonation({ ...gift("d4"), recurring: true });
  const sixth = await createDonation({ ...gift("d4"), recurring: true });
  ok("a donor can have at most 5 monthly gifts", (await prisma.donationPledge.count({ where: { userId: "d4", status: { in: ["active", "paused"] } } })) <= 5 && (err(sixth) === "validation_error" || err(fifth) === "validation_error" || (await prisma.donationPledge.count({ where: { userId: "d4" } })) === 5));

  // ---------- the admin screen ----------
  const summary = await getPledgeSummary();
  ok("the summary counts supporters and what is pledged per currency", summary.supporters >= 2 && (summary.committed.PKR ?? 0) >= 750 + 500);
  ok("the public number counts people, not pledges", (await getMonthlySupporters()) === summary.supporters);
  const rows = await listPledgesAdmin();
  const row = rows.find((r) => r.id === pledge!.id);
  ok("the admin list shows donor, amount, gifts approved and status", row?.donor === "d1" && row.amount === 750 && row.giftsApproved === 2 && row.status === "active");
  ok("a cancelled pledge is not listed", !rows.some((r) => r.id === badPledge!.id));
  ok("an admin ends a pledge, the donor is told, and it is logged", err(await adminCancelPledge("admin", pledge!.id, "Account misuse")) === null
    && (await prisma.donationPledge.findUnique({ where: { id: pledge!.id } }))?.status === "cancelled"
    && (await prisma.notification.count({ where: { userId: "d1", title: "Your monthly gift was ended" } })) === 1
    && (await prisma.adminActionLog.count({ where: { action: "donation_pledge_cancel", targetId: pledge!.id } })) === 1);
  ok("ending it twice is refused", err(await adminCancelPledge("admin", pledge!.id)) === "not_found");
  const remindersFor = (u: string) => prisma.notification.count({ where: { userId: u, title: "Your monthly gift is due" } });
  const d1Before = await remindersFor("d1");
  for (const p of await prisma.donation.findMany({ where: { userId: "d4", status: "pending" }, select: { id: true } })) await review(p.id, true);
  const activeD4 = await prisma.donationPledge.count({ where: { userId: "d4", status: "active" } });
  const swept = await runPledgeReminders(new Date(Date.now() + 90 * DAY));
  ok("once their payments are approved, every active pledge is reminded", swept.reminded === activeD4 && activeD4 >= 1);
  ok("a cancelled pledge is never reminded", (await remindersFor("d1")) === d1Before);

  console.log(fails === 0 ? "\nAll checks passed." : `\n${fails} check(s) failed.`);
  await prisma.$disconnect();
  process.exit(fails === 0 ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
