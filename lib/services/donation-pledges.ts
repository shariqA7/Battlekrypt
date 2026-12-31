// Monthly donation pledges: a promise plus reminders (see lib/donation-pledges.ts). Nothing is charged
// automatically. Each month's gift is an ordinary Donation (proof + admin approval) linked to the pledge.

import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/services/notifications";
import { getFeatureFlags } from "@/lib/services/feature-flags";
import { MAX_ACTIVE_PLEDGES, MAX_REMINDERS, addMonths, cleanPledgeAmount, nextDueAfterPayment, reminderAction, type PledgeAction } from "@/lib/donation-pledges";

type Fail = { error: "validation_error"; message: string } | { error: "not_found" | "feature_off" };
const num = (d: { toString(): string }) => Number(d.toString());
const fail = (message: string): Fail => ({ error: "validation_error", message });

/** Can this donor start another monthly pledge? (a cap so a pledge list can't grow without limit) */
export async function canStartPledge(userId: string): Promise<{ ok: true } | Fail> {
  const open = await prisma.donationPledge.count({ where: { userId, status: { in: ["active", "paused"] } } });
  return open >= MAX_ACTIVE_PLEDGES ? fail(`You can have ${MAX_ACTIVE_PLEDGES} monthly gifts at once. Cancel one first.`) : { ok: true };
}

/** The donor's own pledge, ready to take a payment. One payment waits for approval at a time. */
export async function resolvePledgeForPayment(userId: string, pledgeId: string) {
  const pledge = await prisma.donationPledge.findFirst({ where: { id: pledgeId, userId, status: { in: ["active", "paused"] } } });
  if (!pledge) return { error: "not_found" as const };
  const pending = await prisma.donation.count({ where: { pledgeId, status: "pending" } });
  if (pending > 0) return fail("This month's gift is already waiting for approval.");
  return { pledge: { id: pledge.id, amount: num(pledge.amount), currency: pledge.currency, campaignId: pledge.campaignId, anonymous: pledge.anonymous } };
}

/** The donor ticked "repeat monthly" on a first gift: start the pledge now, due again in a month. */
export async function createPledgeFromDonation(donationId: string) {
  const d = await prisma.donation.findUnique({ where: { id: donationId } });
  if (!d || d.pledgeId) return;
  const pledge = await prisma.donationPledge.create({
    data: { userId: d.userId, campaignId: d.campaignId, amount: d.amount, currency: d.currency, anonymous: d.anonymous, nextDueAt: addMonths(d.createdAt, 1) },
  });
  await prisma.donation.update({ where: { id: d.id }, data: { pledgeId: pledge.id } });
}

/** Called once, right after an admin approves or rejects a donation. */
export async function settlePledgeAfterReview(donationId: string, pledgeId: string | null | undefined, approved: boolean, now: Date) {
  if (!pledgeId) return;
  const [pledge, donation] = await Promise.all([
    prisma.donationPledge.findUnique({ where: { id: pledgeId } }),
    prisma.donation.findUnique({ where: { id: donationId }, select: { createdAt: true } }),
  ]);
  if (!pledge || !donation || pledge.status === "cancelled") return;

  // The pledge's first gift is the "month zero" payment: the pledge was created already due a month later.
  const earlier = await prisma.donation.count({ where: { pledgeId, id: { not: donationId }, createdAt: { lt: donation.createdAt } } });
  const first = earlier === 0;

  if (approved) {
    await prisma.donationPledge.update({
      where: { id: pledgeId },
      data: { status: "active", remindersSent: 0, lastRemindedAt: null, ...(first ? {} : { nextDueAt: nextDueAfterPayment(pledge.nextDueAt, now) }) },
    });
    return;
  }
  // The very first gift was refused, so the donor never actually started giving: close the pledge.
  if (first) await prisma.donationPledge.update({ where: { id: pledgeId }, data: { status: "cancelled", cancelledAt: now } });
}

export async function listMyPledges(userId: string) {
  const rows = await prisma.donationPledge.findMany({ where: { userId, status: { in: ["active", "paused"] } }, orderBy: { createdAt: "asc" } });
  if (rows.length === 0) return [];
  const [pending, campaigns] = await Promise.all([
    prisma.donation.groupBy({ by: ["pledgeId"], where: { pledgeId: { in: rows.map((r) => r.id) }, status: "pending" }, _count: true }),
    prisma.donationCampaign.findMany({ where: { id: { in: rows.map((r) => r.campaignId).filter((x): x is string => !!x) } }, select: { id: true, title: true } }),
  ]);
  const now = Date.now();
  return rows.map((r) => ({
    id: r.id,
    amount: num(r.amount),
    currency: r.currency,
    campaignId: r.campaignId,
    campaignTitle: campaigns.find((c) => c.id === r.campaignId)?.title ?? null,
    status: r.status as "active" | "paused",
    nextDueAt: r.nextDueAt.toISOString(),
    due: r.nextDueAt.getTime() <= now,
    waitingApproval: pending.some((p) => p.pledgeId === r.id),
  }));
}

export async function updatePledge(userId: string, pledgeId: string, action: PledgeAction, amount?: unknown): Promise<Fail | { data: { id: string } }> {
  if (!(await getFeatureFlags()).donations) return { error: "feature_off" };
  const pledge = await prisma.donationPledge.findFirst({ where: { id: pledgeId, userId, status: { in: ["active", "paused"] } } });
  if (!pledge) return { error: "not_found" };
  const now = new Date();
  if (action === "pause") await prisma.donationPledge.update({ where: { id: pledgeId }, data: { status: "paused" } });
  else if (action === "resume") await prisma.donationPledge.update({ where: { id: pledgeId }, data: { status: "active", remindersSent: 0, lastRemindedAt: null } });
  else if (action === "cancel") await prisma.donationPledge.update({ where: { id: pledgeId }, data: { status: "cancelled", cancelledAt: now } });
  else {
    const n = cleanPledgeAmount(amount);
    if (n == null) return fail("Enter an amount more than zero, with at most two decimals.");
    await prisma.donationPledge.update({ where: { id: pledgeId }, data: { amount: n.toFixed(2) } });
  }
  return { data: { id: pledgeId } };
}

/** How many people give monthly (a public number: never who). */
export async function getMonthlySupporters() {
  const rows = await prisma.donationPledge.groupBy({ by: ["userId"], where: { status: "active" } });
  return rows.length;
}

/** Daily job: remind donors whose monthly gift is due; pause a pledge after the reminders go unanswered. */
export async function runPledgeReminders(now = new Date()) {
  if (!(await getFeatureFlags()).donations) return { reminded: 0, paused: 0 };
  const due = await prisma.donationPledge.findMany({ where: { status: "active", nextDueAt: { lte: now } }, take: 500 });
  if (due.length === 0) return { reminded: 0, paused: 0 };
  const pending = await prisma.donation.groupBy({ by: ["pledgeId"], where: { pledgeId: { in: due.map((p) => p.id) }, status: "pending" }, _count: true });
  let reminded = 0;
  let paused = 0;
  for (const p of due) {
    const action = reminderAction({ status: p.status, nextDueAt: p.nextDueAt, remindersSent: p.remindersSent, lastRemindedAt: p.lastRemindedAt, hasPending: pending.some((x) => x.pledgeId === p.id) }, now);
    if (action === "none") continue;
    const amountText = `${num(p.amount)} ${p.currency}`;
    if (action === "remind") {
      // The counter in the condition means two overlapping runs can't both send the same reminder.
      const claimed = await prisma.donationPledge.updateMany({ where: { id: p.id, status: "active", remindersSent: p.remindersSent }, data: { remindersSent: { increment: 1 }, lastRemindedAt: now } });
      if (claimed.count !== 1) continue;
      await notify(p.userId, {
        type: "donation_pledge",
        title: "Your monthly gift is due",
        body: `Your ${amountText} monthly gift to the community fund is due. Send it and upload the screenshot when you're ready. You can pause or stop it any time.`,
        href: `/donate?pledge=${p.id}`,
      });
      reminded++;
    } else {
      const claimed = await prisma.donationPledge.updateMany({ where: { id: p.id, status: "active", remindersSent: { gte: MAX_REMINDERS } }, data: { status: "paused" } });
      if (claimed.count !== 1) continue;
      await notify(p.userId, {
        type: "donation_pledge",
        title: "Your monthly gift is paused",
        body: `We haven't heard back, so your ${amountText} monthly gift is paused. Thank you for what you've given. You can resume it any time from the Donate page.`,
        href: "/donate",
      });
      paused++;
    }
  }
  return { reminded, paused };
}

// ---------------- admin ----------------

/** Totals for the admin overview. "Committed" is what active pledges add up to per month, per currency (paused ones are not counted). */
export async function getPledgeSummary(now = new Date()) {
  const rows = await prisma.donationPledge.findMany({ where: { status: { in: ["active", "paused"] } }, select: { userId: true, amount: true, currency: true, status: true, nextDueAt: true } });
  const active = rows.filter((r) => r.status === "active");
  const committed: Record<string, number> = {};
  for (const r of active) committed[r.currency] = Math.round(((committed[r.currency] ?? 0) + num(r.amount)) * 100) / 100;
  return {
    active: active.length,
    paused: rows.length - active.length,
    supporters: new Set(active.map((r) => r.userId)).size,
    dueNow: active.filter((r) => r.nextDueAt.getTime() <= now.getTime()).length,
    committed,
  };
}

export async function listPledgesAdmin(limit = 200) {
  const rows = await prisma.donationPledge.findMany({
    where: { status: { in: ["active", "paused"] } },
    orderBy: [{ status: "asc" }, { nextDueAt: "asc" }],
    take: limit,
  });
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [users, campaigns, gifts, pending] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, displayName: true, email: true } }),
    prisma.donationCampaign.findMany({ where: { id: { in: rows.map((r) => r.campaignId).filter((x): x is string => !!x) } }, select: { id: true, title: true } }),
    prisma.donation.groupBy({ by: ["pledgeId"], where: { pledgeId: { in: ids }, status: "approved" }, _count: true, _max: { reviewedAt: true } }),
    prisma.donation.groupBy({ by: ["pledgeId"], where: { pledgeId: { in: ids }, status: "pending" }, _count: true }),
  ]);
  const now = Date.now();
  return rows.map((r) => {
    const g = gifts.find((x) => x.pledgeId === r.id);
    const u = users.find((x) => x.id === r.userId);
    return {
      id: r.id,
      donor: u?.displayName ?? "Unknown",
      email: u?.email ?? "",
      anonymous: r.anonymous,
      amount: num(r.amount),
      currency: r.currency,
      campaign: campaigns.find((c) => c.id === r.campaignId)?.title ?? null,
      status: r.status as "active" | "paused",
      nextDueAt: r.nextDueAt.toISOString(),
      overdue: r.status === "active" && r.nextDueAt.getTime() <= now,
      remindersSent: r.remindersSent,
      giftsApproved: g?._count ?? 0,
      lastGiftAt: g?._max.reviewedAt ? g._max.reviewedAt.toISOString() : null,
      waitingApproval: pending.some((x) => x.pledgeId === r.id),
      since: r.createdAt.toISOString(),
    };
  });
}

/** An admin ends a pledge (for example the account was abusive). The donor is told. Gifts already made are untouched. */
export async function adminCancelPledge(adminId: string, pledgeId: string, note?: string): Promise<{ error: "not_found" } | { data: { id: string } }> {
  const pledge = await prisma.donationPledge.findFirst({ where: { id: pledgeId, status: { in: ["active", "paused"] } } });
  if (!pledge) return { error: "not_found" };
  const reason = note?.trim().slice(0, 300) || null;
  await prisma.$transaction([
    prisma.donationPledge.update({ where: { id: pledgeId }, data: { status: "cancelled", cancelledAt: new Date() } }),
    prisma.adminActionLog.create({ data: { adminId, action: "donation_pledge_cancel", targetType: "DonationPledge", targetId: pledgeId, notes: reason } }),
  ]);
  await notify(pledge.userId, {
    type: "donation_pledge",
    title: "Your monthly gift was ended",
    body: reason ? `An admin ended your monthly gift: ${reason}` : "An admin ended your monthly gift. Thank you for what you've given.",
    href: "/donate",
  });
  return { data: { id: pledgeId } };
}
