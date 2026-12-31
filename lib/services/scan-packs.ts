// Scan packs and the admin side of the result-screenshot import: buying extra scans, approving them, the
// pack offer and on/off switch, and the cost view. Rules are in lib/scan-pack-rules.ts; the scan allowance
// itself is lib/services/import-quota.ts.
//
// Same flow as plan purchases: no payment gateway, so the organizer pays outside the app, uploads proof and a
// transaction ID, and an admin approves. Approval adds the scans to OrganizerProfile.packScans.
import { prisma } from "@/lib/prisma";
import { findProofMatches, queueProofCheck } from "@/lib/services/proof-fingerprints";
import { REFERENCE_REQUIRED_MESSAGE, parseReference } from "@/lib/proof-match";
import { normalizeProofInput } from "@/lib/proof-storage";
import { notify } from "@/lib/services/notifications";
import { packTotals, parsePackSettings, parsePacks } from "@/lib/scan-pack-rules";
import { summarizeImages } from "@/lib/import-cost";

export const SCAN_PACK_ERRORS = {
  validation_error: { status: 400, message: "Invalid request." },
  no_account: { status: 403, message: "Only organizers can buy scans." },
  not_for_sale: { status: 409, message: "Scan packs aren't for sale yet. Please contact support." },
  import_off: { status: 409, message: "Screenshot import is switched off for now." },
  already_pending: { status: 409, message: "You already have a scan pack request waiting for review." },
  not_found: { status: 404, message: "Request not found." },
  not_pending: { status: 409, message: "That request has already been reviewed." },
} as const;
export type ScanPackErrorCode = keyof typeof SCAN_PACK_ERRORS;
type Fail = { error: ScanPackErrorCode; message?: string };
const fail = (error: ScanPackErrorCode, message?: string): Fail => ({ error, message });

const num = (d: { toString(): string } | null | undefined) => (d == null ? null : Number(d.toString()));

export interface PackOffer {
  importEnabled: boolean;
  size: number;
  priceAmount: number | null;
  priceCurrency: string | null;
  forSale: boolean; // a price is set
}

export async function getPackOffer(): Promise<PackOffer> {
  const s = await prisma.siteSettings.findUnique({
    where: { id: "singleton" },
    select: { importEnabled: true, scanPackSize: true, scanPackPriceAmount: true, scanPackPriceCurrency: true },
  });
  const priceAmount = num(s?.scanPackPriceAmount);
  const priceCurrency = s?.scanPackPriceCurrency ?? null;
  return {
    importEnabled: s?.importEnabled ?? true,
    size: s?.scanPackSize ?? 1000,
    priceAmount,
    priceCurrency,
    forSale: priceAmount !== null && priceAmount > 0 && !!priceCurrency,
  };
}

export async function requestScanPack(userId: string, input: { packs: unknown; proofUrl: unknown; reference?: unknown }) {
  const packs = parsePacks(input.packs);
  if (packs === null) return fail("validation_error", "Choose how many packs to buy.");
  const proof = normalizeProofInput(input.proofUrl, userId);
  if (!proof) return fail("validation_error", "Proof of payment is required.");
  const reference = parseReference(input.reference);
  if (!reference) return fail("validation_error", REFERENCE_REQUIRED_MESSAGE);

  const org = await prisma.organizerProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!org) return fail("no_account");
  const offer = await getPackOffer();
  if (!offer.importEnabled) return fail("import_off");
  if (!offer.forSale) return fail("not_for_sale");
  if (await prisma.scanPackRequest.findFirst({ where: { organizerId: org.id, status: "pending" }, select: { id: true } })) return fail("already_pending");

  const t = packTotals(packs, offer.size, offer.priceAmount!);
  const request = await prisma.scanPackRequest.create({
    data: {
      organizerId: org.id, userId, packs, scans: t.scans,
      priceAmount: t.total, priceCurrency: offer.priceCurrency!, proofUrl: proof, paymentReference: reference.display,
    },
  });
  await queueProofCheck({ kind: "scan_pack", refId: request.id, userId, organizerId: org.id }, proof, reference.key);
  return { data: { id: request.id, scans: t.scans, total: t.total, currency: offer.priceCurrency! } };
}

export async function listMyScanPackRequests(organizerId: string) {
  const rows = await prisma.scanPackRequest.findMany({ where: { organizerId }, orderBy: { createdAt: "desc" }, take: 10 });
  return rows.map((r) => ({
    id: r.id, packs: r.packs, scans: r.scans, priceAmount: num(r.priceAmount)!, priceCurrency: r.priceCurrency,
    status: r.status, adminNote: r.adminNote, createdAt: r.createdAt,
  }));
}

// ---- admin ---------------------------------------------------------------------------------------------

export async function listPendingScanPacks() {
  const rows = await prisma.scanPackRequest.findMany({
    where: { status: "pending" },
    orderBy: { createdAt: "asc" },
    include: { organizer: { select: { orgName: true, user: { select: { email: true } } } } },
  });
  const duplicates = await findProofMatches("scan_pack", rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id, orgName: r.organizer.orgName, email: r.organizer.user.email, packs: r.packs, scans: r.scans,
    priceAmount: num(r.priceAmount)!, priceCurrency: r.priceCurrency, paymentReference: r.paymentReference,
    duplicate: duplicates.get(r.id) ?? null, createdAt: r.createdAt,
  }));
}

export async function approveScanPack(requestId: string, adminId: string) {
  const done = await prisma.$transaction(async (tx) => {
    const req = await tx.scanPackRequest.findUnique({ where: { id: requestId } });
    if (!req) return fail("not_found");
    // The conditional update is what makes two admins approving at once add the scans only once.
    const flipped = await tx.scanPackRequest.updateMany({
      where: { id: requestId, status: "pending" },
      data: { status: "approved", reviewedById: adminId, reviewedAt: new Date() },
    });
    if (flipped.count !== 1) return fail("not_pending");
    await tx.organizerProfile.update({ where: { id: req.organizerId }, data: { packScans: { increment: req.scans } } });
    // The admin ledger stays complete: an approved pack is money the platform received.
    await tx.paymentRecord.create({
      data: {
        userId: req.userId, kind: "scan_pack", amount: req.priceAmount, currency: req.priceCurrency,
        method: "Screenshot proof", reference: req.id, note: `${req.packs} scan pack${req.packs === 1 ? "" : "s"} (${req.scans.toLocaleString("en-US")} scans)`,
        recordedById: adminId,
      },
    });
    await tx.adminActionLog.create({
      data: { adminId, action: "approved_scan_pack", targetType: "ScanPackRequest", targetId: requestId, notes: `${req.scans} scans` },
    });
    return { data: { userId: req.userId, scans: req.scans } };
  });
  if ("data" in done) {
    await notify(done.data.userId, { type: "plan", title: "Your scan pack was approved", body: `${done.data.scans.toLocaleString("en-US")} scans were added to your account.`, href: "/plans#scans" });
  }
  return done;
}

export async function rejectScanPack(requestId: string, adminId: string, note?: string) {
  const cleanNote = typeof note === "string" && note.trim() ? note.trim().slice(0, 500) : null;
  const done = await prisma.$transaction(async (tx) => {
    const req = await tx.scanPackRequest.findUnique({ where: { id: requestId }, select: { userId: true } });
    if (!req) return fail("not_found");
    const flipped = await tx.scanPackRequest.updateMany({
      where: { id: requestId, status: "pending" },
      data: { status: "rejected", adminNote: cleanNote, reviewedById: adminId, reviewedAt: new Date() },
    });
    if (flipped.count !== 1) return fail("not_pending");
    await tx.adminActionLog.create({ data: { adminId, action: "rejected_scan_pack", targetType: "ScanPackRequest", targetId: requestId, notes: cleanNote } });
    return { data: { userId: req.userId } };
  });
  if ("data" in done) {
    await notify(done.data.userId, { type: "plan", title: "Your scan pack request was declined", body: cleanNote ?? "Check your payment proof and try again.", href: "/plans#scans" });
  }
  return done;
}

/** The import on/off switch and the pack offer. Only the fields sent are changed. */
export async function updateImportSettings(adminId: string, raw: unknown) {
  const parsed = parsePackSettings(raw);
  if (!parsed.ok) return fail("validation_error", parsed.message);
  const v = parsed.value;
  const current = await getPackOffer();
  // A price needs a currency, so it can't be saved half set.
  const price = "scanPackPriceAmount" in v ? v.scanPackPriceAmount : current.priceAmount;
  const currency = "scanPackPriceCurrency" in v ? v.scanPackPriceCurrency : current.priceCurrency;
  if (price != null && !currency) return fail("validation_error", "Choose a currency for the pack price.");
  await prisma.siteSettings.upsert({ where: { id: "singleton" }, create: { id: "singleton", ...v }, update: v });
  await prisma.adminActionLog.create({ data: { adminId, action: "updated_import_settings", targetType: "SiteSettings", targetId: "singleton", notes: JSON.stringify(v) } });
  return { data: await getPackOffer() };
}

/** What the reads cost over the last `days` days, for the admin page. */
export async function getImportCostSummary(days = 30) {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.resultImportImage.findMany({
    where: { createdAt: { gte: since } },
    select: {
      status: true, source: true, costUsd: true, inputTokens: true, outputTokens: true, cacheReadTokens: true,
      import: { select: { organizerId: true, organizer: { select: { orgName: true } } } },
    },
    take: 50_000,
  });
  return {
    days,
    ...summarizeImages(rows.map((r) => ({
      status: r.status, source: r.source, costUsd: num(r.costUsd), inputTokens: r.inputTokens, outputTokens: r.outputTokens,
      cacheReadTokens: r.cacheReadTokens, organizerId: r.import.organizerId, orgName: r.import.organizer.orgName,
    }))),
  };
}
