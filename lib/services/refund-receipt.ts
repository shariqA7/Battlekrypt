// When an organizer marks a refund as sent, the person who PAID confirms whether the money arrived.
//   - "Yes, received": recorded, the organizer is told.
//   - "No, not received": recorded, the organizer is told to check and resend, and (for a cancelled
//     event) a payment dispute is opened for an admin to settle.
//   - No answer in REFUND_ACK_DAYS: counted as received, so an organizer's record never hangs on a silent player.
import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/services/notifications";
import { openDispute } from "@/lib/services/payment-disputes";
import { entryAmount } from "@/lib/registration-amount";
import { formatMoney } from "@/lib/money";

export const REFUND_ACK_DAYS = 7;
const DAY = 24 * 3600_000;
type Err = { error: string; message?: string };
const fail = (error: string, message?: string): Err => ({ error, message });

export async function answerRefundReceipt(userId: string, registrationId: string, received: unknown, now = new Date()) {
  if (typeof received !== "boolean") return fail("validation_error", "Say whether the refund arrived.");
  const reg = await prisma.registration.findUnique({
    where: { id: registrationId },
    select: {
      id: true, refundStatus: true, refundReceivedAt: true, refundNotReceivedAt: true, payerUserId: true, paymentProofUrl: true, tournamentId: true,
      player: { select: { userId: true } },
      tournament: { select: { name: true, status: true, organizer: { select: { userId: true } } } },
    },
  });
  if (!reg) return fail("not_found");
  if ((reg.payerUserId ?? reg.player?.userId) !== userId) return fail("forbidden");
  if (reg.refundStatus !== "refunded") return fail("not_refunded", "There is no refund marked as sent for this entry.");
  if (reg.refundReceivedAt || reg.refundNotReceivedAt) return fail("already_answered", "You already answered this.");

  const t = reg.tournament;
  if (received) {
    const done = await prisma.registration.updateMany({ where: { id: reg.id, refundReceivedAt: null, refundNotReceivedAt: null }, data: { refundReceivedAt: now } });
    if (done.count === 0) return fail("already_answered", "You already answered this.");
    await notify(t.organizer.userId, { type: "refund", title: "A player confirmed their refund", body: `${t.name}: the refund arrived.`, href: `/organizer/dashboard/tournaments/${reg.tournamentId}` }).catch(() => undefined);
    return { data: { received: true as const, disputeOpened: false } };
  }

  const done = await prisma.registration.updateMany({ where: { id: reg.id, refundReceivedAt: null, refundNotReceivedAt: null }, data: { refundNotReceivedAt: now } });
  if (done.count === 0) return fail("already_answered", "You already answered this.");
  // For a cancelled event there is a proper route for "I want my money back": a dispute an admin settles.
  let disputeOpened = false;
  if (t.status === "cancelled" && reg.paymentProofUrl) {
    const d = await openDispute({ userId, registrationId, kind: "event_not_held", reason: "The organizer marked my refund for this cancelled event as sent, but the money has not reached me." });
    disputeOpened = !("error" in d);
  }
  await notify(t.organizer.userId, {
    type: "refund", title: "A player says their refund didn't arrive",
    body: `${t.name}: please check that the refund reached them, and send it again if not.${disputeOpened ? " A dispute was opened for an admin to review." : ""}`, href: `/organizer/dashboard/tournaments/${reg.tournamentId}`,
  }).catch(() => undefined);
  return { data: { received: false as const, disputeOpened } };
}

/** Daily job: a refund marked sent a week ago that nobody answered counts as received. */
export async function acknowledgeOldRefunds(now = new Date()) {
  const r = await prisma.registration.updateMany({
    where: { refundStatus: "refunded", refundReceivedAt: null, refundNotReceivedAt: null, refundDecidedAt: { lte: new Date(now.getTime() - REFUND_ACK_DAYS * DAY) } },
    data: { refundReceivedAt: now },
  });
  return { acknowledged: r.count };
}

/** A player's refunds: what is coming, and what they still need to confirm. */
export async function listMyRefunds(userId: string) {
  const rows = await prisma.registration.findMany({
    where: { refundStatus: { in: ["owed", "refunded"] }, OR: [{ payerUserId: userId }, { payerUserId: null, player: { userId } }] },
    orderBy: { refundDecidedAt: "desc" }, take: 50,
    select: {
      id: true, refundStatus: true, refundReceivedAt: true, refundNotReceivedAt: true, refundDecidedAt: true, paidAmount: true,
      tournament: { select: { name: true, slug: true, entryFeeAmount: true, entryFeeCurrency: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id, session: r.tournament.name, slug: r.tournament.slug, sent: r.refundStatus === "refunded",
    amount: entryAmount(r, r.tournament), currency: r.tournament.entryFeeCurrency,
    answer: r.refundReceivedAt ? ("received" as const) : r.refundNotReceivedAt ? ("not_received" as const) : null,
    decidedAt: r.refundDecidedAt,
  }));
}

export const refundLabel = (amount: number | null, currency: string | null) => (amount !== null && currency ? formatMoney(amount, currency) : "your entry fee");
