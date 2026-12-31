// Result-screenshot import: the scan allowance, on the database. Rules and maths are in lib/import-quota.ts.
//
// A scan is RESERVED just before the model is called and GIVEN BACK if our side fails, so a failure never
// costs the organizer a scan and two screenshots sent at once can never overspend the allowance: each
// reserve is a single conditional UPDATE that only succeeds while scans are left.
import { prisma } from "@/lib/prisma";
import { resolvePlan } from "@/lib/plans";
import { computeBalance, usageMonth, type ImportBalance } from "@/lib/import-quota";

export type ScanSource = "plan" | "pack";

export type Reservation =
  | { ok: true; source: ScanSource; month: string }
  | { ok: false; reason: "no_scans" };

/** The plan's scans per month for an organizer (0 when the plan has no import, or the plan has lapsed). */
export async function planScanLimit(organizerId: string): Promise<number> {
  const org = await prisma.organizerProfile.findUnique({
    where: { id: organizerId },
    select: { planCode: true, planExpiresAt: true, nextPlanCode: true, nextPlanStartsAt: true, nextPlanDays: true },
  });
  if (!org) return 0;
  const plan = await resolvePlan("organizer", org);
  return plan.limits.maxImportScansPerMonth;
}

export async function getImportBalance(organizerId: string, now: Date = new Date()): Promise<ImportBalance> {
  const [org, usage, planLimit] = await Promise.all([
    prisma.organizerProfile.findUnique({ where: { id: organizerId }, select: { packScans: true } }),
    prisma.importUsage.findUnique({ where: { organizerId_month: { organizerId, month: usageMonth(now) } }, select: { used: true } }),
    planScanLimit(organizerId),
  ]);
  return computeBalance({ planLimit, planUsed: usage?.used ?? 0, packScans: org?.packScans ?? 0, now });
}

/**
 * Take one scan: from the plan's monthly allowance first, then from bought scans. Returns where it came
 * from so it can be given back to the same place. `planLimit` is passed in so a batch reads the plan once.
 */
export async function reserveScan(organizerId: string, planLimit: number, now: Date = new Date()): Promise<Reservation> {
  const month = usageMonth(now);
  if (planLimit > 0) {
    // The row for this month is created on first use; two requests racing to create it is harmless.
    await prisma.importUsage.createMany({ data: [{ organizerId, month }], skipDuplicates: true });
    const took = await prisma.importUsage.updateMany({
      where: { organizerId, month, used: { lt: planLimit } },
      data: { used: { increment: 1 } },
    });
    if (took.count === 1) return { ok: true, source: "plan", month };
  }
  const bought = await prisma.organizerProfile.updateMany({
    where: { id: organizerId, packScans: { gt: 0 } },
    data: { packScans: { decrement: 1 } },
  });
  if (bought.count === 1) return { ok: true, source: "pack", month };
  return { ok: false, reason: "no_scans" };
}

/** Give a reserved scan back (our side failed, or the screenshot was discarded before it was read). */
export async function releaseScan(organizerId: string, source: ScanSource, month: string): Promise<void> {
  if (source === "plan") {
    // Never below zero, and back into the month it was taken from.
    await prisma.importUsage.updateMany({ where: { organizerId, month, used: { gt: 0 } }, data: { used: { decrement: 1 } } });
  } else {
    await prisma.organizerProfile.update({ where: { id: organizerId }, data: { packScans: { increment: 1 } } });
  }
}
