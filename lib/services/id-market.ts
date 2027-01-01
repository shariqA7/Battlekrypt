// Game ID marketplace (pilot). Verified organizers list game accounts at a fixed price or as an auction. The platform
// never holds money: buyer and seller deal directly, the platform records the sale and invoices the seller a fee.
//
// How a sale moves (status):
//   pending_review -> active                      an admin approves it (when review is on)
//   active (fixed)   -> reserved                  a buyer clicks Buy: the account is held for THAT buyer only, atomically
//   active (auction) -> awarded                   the auction ends: the highest bidder is offered the account;
//                                                 if they don't respond in time they get a strike and the next bidder is offered it
//   reserved/awarded -> (buyer says yes) -> seller hands over -> buyer confirms, or 3 days of silence -> sold + fee invoice
//   reserved/awarded -> disputed                  the buyer reports a problem; an admin decides (sold, or cancelled)
// Late transitions are applied lazily whenever a listing is read or acted on (settleListing), and swept by a job, so
// nothing depends on a cron firing on time.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolvePlan } from "@/lib/plans";
import { notify } from "@/lib/services/notifications";
import { createMarketplaceFeeInvoice } from "@/lib/services/invoices";
import { formatMoney } from "@/lib/money";
import {
  CONFIRM_DAYS, DEAL_HOURS, MAX_OPEN_LISTINGS, OFFER_HOURS, SELLER_LOSS_DAYS, SELLER_LOSS_LIMIT,
  anonymousLabels, bidSummary, checkBid, cleanListing, extendedEnd, feeFor, hoursFrom, isBlockedByStrikes, offerOrder,
  type BidRow, type ListingInput,
} from "@/lib/id-market";

export type Fail = { error: string; message: string; status: number };
const fail = (error: string, message: string, status = 409): Fail => ({ error, message, status });
const num = (d: { toString(): string } | null | undefined) => (d == null ? null : Number(d.toString()));
const DAY = 86_400_000;

async function lock(tx: Prisma.TransactionClient, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`idlisting:${id}`}, 0))`;
}

// ---------------- settings ----------------

export async function getMarketSettings() {
  const s = await prisma.siteSettings.findUnique({ where: { id: "singleton" } });
  return { enabled: s?.idMarketEnabled ?? false, needsReview: s?.idMarketNeedsReview ?? true, feePercent: num(s?.idMarketFeePercent) ?? 5, feeMin: num(s?.idMarketFeeMin) ?? 1 };
}

export async function updateMarketSettings(input: { enabled?: unknown; needsReview?: unknown; feePercent?: unknown; feeMin?: unknown }): Promise<Fail | { data: Awaited<ReturnType<typeof getMarketSettings>> }> {
  const data: Prisma.SiteSettingsUpdateInput = {};
  if (input.enabled !== undefined) { if (typeof input.enabled !== "boolean") return fail("validation_error", "Invalid setting.", 400); data.idMarketEnabled = input.enabled; }
  if (input.needsReview !== undefined) { if (typeof input.needsReview !== "boolean") return fail("validation_error", "Invalid setting.", 400); data.idMarketNeedsReview = input.needsReview; }
  if (input.feePercent !== undefined) {
    const n = Number(input.feePercent);
    if (!Number.isFinite(n) || n < 0 || n > 30) return fail("validation_error", "The fee must be between 0% and 30%.", 400);
    data.idMarketFeePercent = n.toFixed(2);
  }
  if (input.feeMin !== undefined) {
    const n = Number(input.feeMin);
    if (!Number.isFinite(n) || n < 0 || n > 1000) return fail("validation_error", "The minimum fee must be between 0 and 1000.", 400);
    data.idMarketFeeMin = n.toFixed(2);
  }
  await prisma.siteSettings.upsert({ where: { id: "singleton" }, update: data, create: { id: "singleton", ...(data as Prisma.SiteSettingsCreateInput) } });
  return { data: await getMarketSettings() };
}

/** An admin decides, game by game, whose accounts may be listed (publisher rules differ). */
export async function setGameIdSales(gameId: string, allowed: boolean) {
  const r = await prisma.game.updateMany({ where: { id: gameId }, data: { allowIdSales: allowed } });
  return r.count === 1 ? { data: { gameId, allowed } } : fail("not_found", "Game not found.", 404);
}

// ---------------- who may sell, who may buy ----------------

export async function sellerEligibility(userId: string, now = new Date()): Promise<{ ok: true; organizerId: string } | { ok: false; reason: string; message: string }> {
  const settings = await getMarketSettings();
  if (!settings.enabled) return { ok: false, reason: "market_off", message: "The Game ID marketplace isn't open yet." };
  const org = await prisma.organizerProfile.findUnique({ where: { userId } });
  if (!org) return { ok: false, reason: "not_organizer", message: "Only organizers can list game IDs." };
  if (org.reportsPausedAt) return { ok: false, reason: "reports_paused", message: "Your selling is paused while player reports are reviewed. Contact support." };
  const plan = await resolvePlan("organizer", org, now);
  if (!plan.isPaid) return { ok: false, reason: "paid_plan_required", message: "Selling game IDs needs a paid organizer plan." };
  const idn = await prisma.identityVerification.findUnique({ where: { organizerId: org.id }, select: { status: true, validUntil: true } });
  if (!idn || idn.status !== "approved" || (idn.validUntil && idn.validUntil <= now)) {
    return { ok: false, reason: "identity_required", message: "Selling game IDs needs a verified identity. Complete the identity check first." };
  }
  const lost = await prisma.idListing.count({ where: { sellerUserId: userId, disputeOutcome: "for_buyer", disputeResolvedAt: { gte: new Date(now.getTime() - SELLER_LOSS_DAYS * DAY) } } });
  if (lost >= SELLER_LOSS_LIMIT) return { ok: false, reason: "seller_blocked", message: "Your selling is paused after disputes decided against you. Contact support." };
  const overdue = await prisma.invoice.count({ where: { organizerId: org.id, source: "marketplace_fee", status: { in: ["unpaid", "proof_submitted"] }, dueDate: { lt: now } } });
  if (overdue > 0) return { ok: false, reason: "fees_overdue", message: "Pay your overdue marketplace fee invoice to list more accounts." };
  return { ok: true, organizerId: org.id };
}

async function buyerEligibility(userId: string, now: Date): Promise<null | Fail> {
  const settings = await getMarketSettings();
  if (!settings.enabled) return fail("market_off", "The Game ID marketplace isn't open yet.", 403);
  const player = await prisma.playerProfile.findUnique({ where: { userId }, select: { birthDate: true } });
  if (!player?.birthDate) return fail("adult_required", "Add your date of birth to your profile first. You must be 18 or older to buy or bid.", 403);
  const eighteen = new Date(player.birthDate); eighteen.setUTCFullYear(eighteen.getUTCFullYear() + 18);
  if (eighteen > now) return fail("adult_required", "You must be 18 or older to buy or bid on game IDs.", 403);
  const strikes = await prisma.idBuyerStrike.findMany({ where: { userId }, select: { createdAt: true } });
  if (isBlockedByStrikes(strikes.map((s) => s.createdAt), now)) return fail("buyer_blocked", "You can't bid or buy right now because of too many unanswered offers.", 403);
  return null;
}

const cleanContact = (v: unknown) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s.length >= 5 && s.length <= 120 ? s : null;
};

// ---------------- listing ----------------

export async function createListing(userId: string, input: ListingInput, now = new Date()): Promise<Fail | { data: { id: string; status: string } }> {
  const elig = await sellerEligibility(userId, now);
  if (!elig.ok) return fail(elig.reason, elig.message, 403);
  const settings = await getMarketSettings();

  const mediaHost = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname : null;
  const clean = cleanListing(input, mediaHost);
  if (!clean.ok) return fail("validation_error", clean.message, 400);
  const d = clean.data;

  const game = await prisma.game.findFirst({ where: { id: d.gameId, isApproved: true, allowIdSales: true }, select: { id: true } });
  if (!game) return fail("game_not_allowed", "Accounts of that game can't be listed here.", 400);
  const open = await prisma.idListing.count({ where: { sellerUserId: userId, status: { in: ["pending_review", "active", "reserved", "awarded", "disputed"] } } });
  if (open >= MAX_OPEN_LISTINGS) return fail("too_many_listings", `You can have ${MAX_OPEN_LISTINGS} open listings at once.`);

  const live = !settings.needsReview;
  const listing = await prisma.idListing.create({
    data: {
      sellerUserId: userId,
      organizerId: elig.organizerId,
      gameId: d.gameId,
      title: d.title,
      description: d.description,
      saleType: d.saleType,
      status: live ? "active" : "pending_review",
      currency: d.currency,
      fixedPrice: d.fixedPrice,
      startPrice: d.startPrice,
      minIncrement: d.minIncrement,
      durationHours: d.durationHours,
      endsAt: live && d.durationHours ? hoursFrom(now, d.durationHours) : null,
      sellerContact: d.sellerContact,
      feePercent: settings.feePercent,
      feeMin: settings.feeMin,
      media: { create: d.media.map((m, i) => ({ kind: m.kind, url: m.url, sortOrder: i })) },
    },
  });
  return { data: { id: listing.id, status: listing.status } };
}

export async function reviewListing(adminId: string, id: string, approve: boolean, note?: string, now = new Date()): Promise<Fail | { data: { id: string; status: string } }> {
  const l = await prisma.idListing.findUnique({ where: { id } });
  if (!l) return fail("not_found", "Listing not found.", 404);
  if (l.status !== "pending_review") return fail("already_decided", "This listing was already reviewed.");
  const text = note?.trim().slice(0, 500) || null;
  if (!approve && !text) return fail("validation_error", "Say why it was rejected so the seller can fix it.", 400);
  const status = approve ? "active" : "rejected";
  const claimed = await prisma.idListing.updateMany({
    where: { id, status: "pending_review" },
    data: { status, reviewNote: text, reviewedById: adminId, reviewedAt: now, ...(approve && l.durationHours ? { endsAt: hoursFrom(now, l.durationHours) } : {}) },
  });
  if (claimed.count !== 1) return fail("already_decided", "This listing was already reviewed.");
  await prisma.adminActionLog.create({ data: { adminId, action: approve ? "id_listing_approve" : "id_listing_reject", targetType: "IdListing", targetId: id, notes: text } });
  await notify(l.sellerUserId, {
    type: "id_market",
    title: approve ? "Your listing is live" : "Your listing wasn't approved",
    body: approve ? l.title : `${l.title}: ${text}`,
    href: `/marketplace/${id}`,
  });
  return { data: { id, status } };
}

export async function cancelListing(userId: string, id: string): Promise<Fail | { data: { id: string } }> {
  const l = await prisma.idListing.findUnique({ where: { id } });
  if (!l || l.sellerUserId !== userId) return fail("not_found", "Listing not found.", 404);
  if (!["pending_review", "active", "negotiating"].includes(l.status)) return fail("not_allowed", "This listing can't be cancelled now.");
  if (l.saleType === "auction" && l.bidCount > 0) return fail("has_bids", "An auction with bids can't be cancelled.");
  const claimed = await prisma.idListing.updateMany({ where: { id, status: l.status, bidCount: 0 }, data: { status: "cancelled" } });
  return claimed.count === 1 ? { data: { id } } : fail("not_allowed", "This listing can't be cancelled now.");
}

// ---------------- settling what time has changed ----------------

type Note = { userId: string; title: string; body: string; href: string };
const note = (userId: string, title: string, body: string, id: string): Note => ({ userId, title, body, href: `/marketplace/${id}` });

type Listing = Prisma.IdListingGetPayload<{ include: { bids: true } }>;
const toRows = (l: Listing): BidRow[] => l.bids.map((b) => ({ id: b.id, bidderId: b.bidderId, amount: num(b.amount)!, createdAt: b.createdAt, offerState: b.offerState }));

/** Offer the account to the next bidder in line, or end the auction unsold when nobody is left. */
async function offerNext(tx: Prisma.TransactionClient, l: Listing, now: Date, notes: Note[]) {
  const order = offerOrder(toRows(l));
  const next = order[0];
  if (!next) {
    await tx.idListing.update({ where: { id: l.id }, data: { status: "ended_unsold", dealBuyerId: null, dealAmount: null, dealBuyerContact: null, dealOfferedAt: null, dealAcceptedAt: null, dealExpiresAt: null } });
    notes.push(note(l.sellerUserId, "Your auction ended without a sale", l.title, l.id));
    return;
  }
  const bid = l.bids.find((b) => b.id === next.id)!;
  await tx.idBid.update({ where: { id: bid.id }, data: { offerState: "offered", offeredAt: now } });
  await tx.idListing.update({
    where: { id: l.id },
    data: { status: "awarded", dealBuyerId: bid.bidderId, dealAmount: bid.amount, dealBuyerContact: bid.contact, dealOfferedAt: now, dealAcceptedAt: null, dealExpiresAt: hoursFrom(now, OFFER_HOURS), dealExtended: false },
  });
  notes.push(note(bid.bidderId, "You can buy this account", `${l.title}: your bid of ${formatMoney(num(bid.amount)!, l.currency)} is next in line. Respond within ${OFFER_HOURS} hours or it goes to the next bidder.`, l.id));
  notes.push(note(l.sellerUserId, "A bidder is next in line", `${l.title}: contact the bidder from the listing page.`, l.id));
}

async function strike(tx: Prisma.TransactionClient, userId: string, listingId: string, reason: string) {
  await tx.idBuyerStrike.create({ data: { userId, listingId, reason } });
}

/** Turn a completed deal into a sale, and bill the seller's fee. The claim makes it happen once, however many ask. */
async function finishSale(listingId: string, now: Date): Promise<boolean> {
  const l = await prisma.idListing.findUnique({ where: { id: listingId } });
  if (!l || !l.dealAmount) return false;
  const price = num(l.dealAmount)!;
  const fee = feeFor(price, num(l.feePercent)!, num(l.feeMin)!);
  const claimed = await prisma.idListing.updateMany({
    where: { id: listingId, status: { in: ["reserved", "awarded", "disputed"] } },
    data: { status: "sold", soldAt: now, feeAmount: fee },
  });
  if (claimed.count !== 1) return false;
  await issueFeeInvoice(listingId);
  await Promise.all([
    notify(l.sellerUserId, { type: "id_market", title: "Sale completed", body: `${l.title} sold for ${formatMoney(price, l.currency)}.${l.saleType === "offer" ? "" : ` Your fee is ${formatMoney(fee, l.currency)}.`}`, href: `/marketplace/${listingId}` }),
    l.dealBuyerId ? notify(l.dealBuyerId, { type: "id_market", title: "Purchase completed", body: l.title, href: `/marketplace/${listingId}` }) : Promise.resolve(),
  ]);
  return true;
}

async function issueFeeInvoice(listingId: string) {
  const l = await prisma.idListing.findUnique({ where: { id: listingId } });
  if (!l || l.status !== "sold" || l.feeInvoiceId || l.feeVoidedAt || !l.feeAmount || num(l.feeAmount)! <= 0) return;
  const r = await createMarketplaceFeeInvoice({ organizerId: l.organizerId, amount: num(l.feeAmount)!, currency: l.currency, description: `Game ID sale fee: ${l.title}` });
  if ("data" in r) await prisma.idListing.updateMany({ where: { id: listingId, feeInvoiceId: null }, data: { feeInvoiceId: r.data.id } });
}

/** Apply every change that time has made due to this listing. Safe to call as often as you like. */
export async function settleListing(id: string, now = new Date()): Promise<void> {
  for (let i = 0; i < 6; i++) {
    const notes: Note[] = [];
    let again = false;
    let autoConfirm = false;
    await prisma.$transaction(async (tx) => {
      await lock(tx, id);
      const l = await tx.idListing.findUnique({ where: { id }, include: { bids: true } });
      if (!l) return;
      const due = (d: Date | null) => !!d && d <= now;

      if (l.status === "active" && l.saleType === "auction" && due(l.endsAt)) {
        await offerNext(tx, l, now, notes);
        again = true;
      } else if (l.status === "awarded" && !l.dealAcceptedAt && due(l.dealExpiresAt)) {
        // The bidder who was offered the account didn't respond: a strike, and the next bidder is offered it.
        const bid = l.bids.find((b) => b.offerState === "offered");
        if (bid) {
          await tx.idBid.update({ where: { id: bid.id }, data: { offerState: "expired" } });
          await strike(tx, bid.bidderId, l.id, "no_response");
          notes.push(note(bid.bidderId, "You missed your chance to buy", `${l.title}: you didn't respond in time, so it was offered to the next bidder. Repeated misses stop you bidding.`, l.id));
        }
        const fresh = await tx.idListing.findUnique({ where: { id }, include: { bids: true } });
        await offerNext(tx, fresh!, now, notes);
        again = true;
      } else if ((l.status === "reserved" || l.status === "awarded") && l.dealAcceptedAt && !l.handedOverAt && due(l.dealExpiresAt)) {
        // The buyer said yes but the seller never handed the account over in time: release it.
        if (l.saleType === "fixed") {
          await tx.idListing.update({ where: { id }, data: { status: "active", dealBuyerId: null, dealAmount: null, dealBuyerContact: null, dealOfferedAt: null, dealAcceptedAt: null, dealExpiresAt: null, dealExtended: false } });
        } else {
          await tx.idListing.update({ where: { id }, data: { status: "ended_unsold", dealBuyerId: null, dealAmount: null, dealBuyerContact: null, dealOfferedAt: null, dealAcceptedAt: null, dealExpiresAt: null } });
        }
        if (l.dealBuyerId) notes.push(note(l.dealBuyerId, "The deal timed out", `${l.title}: the seller didn't hand the account over in time, so it was released.`, l.id));
        notes.push(note(l.sellerUserId, "A deal timed out", `${l.title} was released because you didn't mark it handed over in time.`, l.id));
      } else if ((l.status === "reserved" || l.status === "awarded") && l.handedOverAt && due(l.confirmDueAt)) {
        autoConfirm = true;
      }
    });
    for (const n of notes) await notify(n.userId, { type: "id_market", title: n.title, body: n.body, href: n.href });
    if (autoConfirm) await finishSale(id, now);
    if (!again && !autoConfirm) return;
  }
}

// ---------------- buying ----------------

/** Fixed price: hold the account for this buyer. Only one buyer can ever get it. */
export async function buyFixed(userId: string, id: string, contact: unknown, now = new Date()): Promise<Fail | { data: { sellerContact: string; expiresAt: Date } }> {
  const blocked = await buyerEligibility(userId, now);
  if (blocked) return blocked;
  const c = cleanContact(contact);
  if (!c) return fail("contact_required", "Add how the seller can reach you (a WhatsApp number, for example).", 400);
  await settleListing(id, now);
  const l = await prisma.idListing.findUnique({ where: { id } });
  if (!l || l.saleType !== "fixed") return fail("not_found", "Listing not found.", 404);
  if (l.sellerUserId === userId) return fail("own_listing", "You can't buy your own listing.", 403);
  const expires = hoursFrom(now, DEAL_HOURS);
  // One statement decides the winner: it only matches while the listing is still active, so a second buyer matches nothing.
  const claimed = await prisma.idListing.updateMany({
    where: { id, status: "active", saleType: "fixed" },
    data: { status: "reserved", dealBuyerId: userId, dealAmount: l.fixedPrice, dealBuyerContact: c, dealOfferedAt: now, dealAcceptedAt: now, dealExpiresAt: expires, dealExtended: false },
  });
  if (claimed.count !== 1) {
    const now2 = await prisma.idListing.findUnique({ where: { id }, select: { status: true } });
    return fail("unavailable", now2?.status === "sold" ? "This account has been sold." : "Someone else has just reserved this account.");
  }
  await notify(l.sellerUserId, { type: "id_market", title: "Someone is buying your account", body: `${l.title}: the buyer's contact is on the listing page. Hand it over within ${DEAL_HOURS} hours.`, href: `/marketplace/${id}` });
  return { data: { sellerContact: l.sellerContact, expiresAt: expires } };
}

export async function placeBid(userId: string, id: string, amount: unknown, contact: unknown, now = new Date()): Promise<Fail | { data: ReturnType<typeof bidSummary> & { endsAt: Date | null } }> {
  const blocked = await buyerEligibility(userId, now);
  if (blocked) return blocked;
  const c = cleanContact(contact);
  if (!c) return fail("contact_required", "Add how the seller can reach you (a WhatsApp number, for example). Only the seller sees it, and only if you win.", 400);
  await settleListing(id, now);

  let previousLeader: string | null = null;
  const result = await prisma.$transaction(async (tx) => {
    await lock(tx, id);
    const l = await tx.idListing.findUnique({ where: { id }, include: { bids: { orderBy: [{ amount: "desc" }, { createdAt: "asc" }], take: 1 } } });
    if (!l || l.saleType !== "auction") return fail("not_found", "Listing not found.", 404);
    if (l.sellerUserId === userId) return fail("own_listing", "You can't bid on your own listing.", 403);
    if (l.status !== "active" || !l.endsAt || l.endsAt <= now) return fail("auction_closed", "This auction has ended.");
    const leader = l.bids[0]?.bidderId ?? null;
    const check = checkBid({ amount, current: num(l.currentBid), startPrice: num(l.startPrice)!, minIncrement: num(l.minIncrement)!, leaderId: leader, bidderId: userId });
    if (!check.ok) {
      const msg = check.error === "already_leading" ? "You already have the highest bid." : check.error === "bad_amount" ? "Enter a valid bid (at most two decimals)." : `Your bid must be at least ${formatMoney(check.minimum, l.currency)}.`;
      return fail(check.error, msg, check.error === "bad_amount" ? 400 : 409);
    }
    const value = Number(amount);
    await tx.idBid.create({ data: { listingId: id, bidderId: userId, amount: value.toFixed(2), contact: c } });
    const ext = extendedEnd(l.endsAt, now, l.extensions);
    await tx.idListing.update({ where: { id }, data: { currentBid: value.toFixed(2), bidCount: { increment: 1 }, ...(ext ? { endsAt: ext, extensions: { increment: 1 } } : {}) } });
    previousLeader = leader;
    const mine = await tx.idBid.findFirst({ where: { listingId: id, bidderId: userId }, orderBy: { amount: "desc" } });
    return { data: { ...bidSummary({ current: value, startPrice: num(l.startPrice)!, minIncrement: num(l.minIncrement)!, yourTop: num(mine?.amount), leaderId: userId, viewerId: userId }), endsAt: ext ?? l.endsAt } };
  });
  if ("data" in result && previousLeader && previousLeader !== userId) {
    const l = await prisma.idListing.findUnique({ where: { id }, select: { title: true } });
    await notify(previousLeader, { type: "id_market", title: "You've been outbid", body: l?.title ?? "A listing you bid on", href: `/marketplace/${id}` });
  }
  return result;
}

/** The auction winner (or the next bidder in line) says yes. */
export async function acceptOffer(userId: string, id: string, now = new Date()): Promise<Fail | { data: { sellerContact: string; expiresAt: Date } }> {
  await settleListing(id, now);
  const l = await prisma.idListing.findUnique({ where: { id } });
  if (!l || l.dealBuyerId !== userId || l.status !== "awarded") return fail("not_allowed", "There is no offer waiting for you on this listing.", 404);
  if (l.dealAcceptedAt) return fail("already_accepted", "You already accepted this.");
  const expires = hoursFrom(now, DEAL_HOURS);
  const claimed = await prisma.idListing.updateMany({ where: { id, status: "awarded", dealBuyerId: userId, dealAcceptedAt: null, dealExpiresAt: { gt: now } }, data: { dealAcceptedAt: now, dealExpiresAt: expires } });
  if (claimed.count !== 1) return fail("offer_expired", "Your offer has expired.");
  await prisma.idBid.updateMany({ where: { listingId: id, bidderId: userId, offerState: "offered" }, data: { offerState: "accepted" } });
  await notify(l.sellerUserId, { type: "id_market", title: "The winning bidder accepted", body: `${l.title}: hand the account over within ${DEAL_HOURS} hours.`, href: `/marketplace/${id}` });
  return { data: { sellerContact: l.sellerContact, expiresAt: expires } };
}

/** The seller gives up on a bidder who isn't responding. Counts as a strike only if they had a fair chance (2 hours). */
export async function skipBidder(sellerId: string, id: string, now = new Date()): Promise<Fail | { data: { id: string } }> {
  await settleListing(id, now);
  const notes: Note[] = [];
  const out = await prisma.$transaction(async (tx) => {
    await lock(tx, id);
    const l = await tx.idListing.findUnique({ where: { id }, include: { bids: true } });
    if (!l || l.sellerUserId !== sellerId) return fail("not_found", "Listing not found.", 404);
    if (l.status !== "awarded" || l.dealAcceptedAt) return fail("not_allowed", "There is no unanswered offer to skip.");
    const bid = l.bids.find((b) => b.offerState === "offered");
    if (bid) {
      await tx.idBid.update({ where: { id: bid.id }, data: { offerState: "skipped" } });
      if (l.dealOfferedAt && now.getTime() - l.dealOfferedAt.getTime() >= 2 * 3_600_000) await strike(tx, bid.bidderId, id, "no_response");
      notes.push(note(bid.bidderId, "The seller moved on", `${l.title}: the seller offered the account to the next bidder.`, id));
    }
    const fresh = await tx.idListing.findUnique({ where: { id }, include: { bids: true } });
    await offerNext(tx, fresh!, now, notes);
    return { data: { id } };
  });
  for (const n of notes) await notify(n.userId, { type: "id_market", title: n.title, body: n.body, href: n.href });
  return out;
}

export async function extendDeal(sellerId: string, id: string, now = new Date()): Promise<Fail | { data: { expiresAt: Date } }> {
  await settleListing(id, now);
  const l = await prisma.idListing.findUnique({ where: { id } });
  if (!l || l.sellerUserId !== sellerId) return fail("not_found", "Listing not found.", 404);
  if (!["reserved", "awarded"].includes(l.status) || !l.dealAcceptedAt || l.handedOverAt || !l.dealExpiresAt) return fail("not_allowed", "There is no deal to extend.");
  if (l.dealExtended) return fail("already_extended", "You can extend a deal once.");
  const expires = hoursFrom(l.dealExpiresAt, DEAL_HOURS);
  const claimed = await prisma.idListing.updateMany({ where: { id, dealExtended: false, handedOverAt: null, dealExpiresAt: { gt: now } }, data: { dealExtended: true, dealExpiresAt: expires } });
  return claimed.count === 1 ? { data: { expiresAt: expires } } : fail("not_allowed", "This deal can't be extended now.");
}

export async function markHandedOver(sellerId: string, id: string, now = new Date()): Promise<Fail | { data: { confirmDueAt: Date } }> {
  await settleListing(id, now);
  const l = await prisma.idListing.findUnique({ where: { id } });
  if (!l || l.sellerUserId !== sellerId) return fail("not_found", "Listing not found.", 404);
  if (!["reserved", "awarded"].includes(l.status) || !l.dealAcceptedAt) return fail("not_allowed", "There is no accepted deal to hand over.");
  if (l.handedOverAt) return fail("already_done", "You already marked this handed over.");
  const due = new Date(now.getTime() + CONFIRM_DAYS * DAY);
  const claimed = await prisma.idListing.updateMany({ where: { id, handedOverAt: null, status: { in: ["reserved", "awarded"] } }, data: { handedOverAt: now, confirmDueAt: due } });
  if (claimed.count !== 1) return fail("not_allowed", "This can't be marked handed over now.");
  if (l.dealBuyerId) await notify(l.dealBuyerId, { type: "id_market", title: "Check your account", body: `${l.title}: the seller says it is handed over. Confirm it works, or report a problem within ${CONFIRM_DAYS} days.`, href: `/marketplace/${id}` });
  return { data: { confirmDueAt: due } };
}

export async function confirmReceived(buyerId: string, id: string, now = new Date()): Promise<Fail | { data: { id: string } }> {
  const l = await prisma.idListing.findUnique({ where: { id } });
  if (!l || l.dealBuyerId !== buyerId) return fail("not_found", "Listing not found.", 404);
  if (!["reserved", "awarded"].includes(l.status) || !l.handedOverAt) return fail("not_allowed", "The seller hasn't marked this handed over yet.");
  return (await finishSale(id, now)) ? { data: { id } } : fail("not_allowed", "This sale can't be confirmed now.");
}

export async function openDispute(buyerId: string, id: string, reason: unknown, now = new Date()): Promise<Fail | { data: { id: string } }> {
  const text = typeof reason === "string" ? reason.trim() : "";
  if (text.length < 10 || text.length > 1000) return fail("validation_error", "Describe what went wrong in 10 to 1000 characters.", 400);
  const l = await prisma.idListing.findUnique({ where: { id } });
  if (!l || l.dealBuyerId !== buyerId) return fail("not_found", "Listing not found.", 404);
  if (!["reserved", "awarded"].includes(l.status) || !l.dealAcceptedAt) return fail("not_allowed", "There is no accepted deal to dispute.");
  const claimed = await prisma.idListing.updateMany({ where: { id, status: l.status, dealBuyerId: buyerId }, data: { status: "disputed", disputeReason: text, disputeOpenedAt: now } });
  if (claimed.count !== 1) return fail("not_allowed", "This can't be disputed now.");
  await notify(l.sellerUserId, { type: "id_market", title: "A buyer reported a problem", body: `${l.title}: an admin will review it.`, href: `/marketplace/${id}` });
  return { data: { id } };
}

export async function resolveDispute(adminId: string, id: string, outcome: "for_buyer" | "for_seller", adminNote?: string, now = new Date()): Promise<Fail | { data: { id: string; status: string } }> {
  const l = await prisma.idListing.findUnique({ where: { id } });
  if (!l) return fail("not_found", "Listing not found.", 404);
  if (l.status !== "disputed") return fail("not_disputed", "This listing isn't in a dispute.");
  const text = adminNote?.trim().slice(0, 500) || null;
  await prisma.idListing.update({ where: { id }, data: { disputeOutcome: outcome, disputeNote: text, disputeResolvedById: adminId, disputeResolvedAt: now } });
  await prisma.adminActionLog.create({ data: { adminId, action: "id_dispute_" + outcome, targetType: "IdListing", targetId: id, notes: text } });
  if (outcome === "for_seller") {
    await finishSale(id, now);
  } else {
    // The buyer was right: no sale and no fee. The seller's loss counts toward pausing their selling.
    await prisma.idListing.update({ where: { id }, data: { status: "cancelled" } });
    if (l.dealBuyerId) await notify(l.dealBuyerId, { type: "id_market", title: "Your report was upheld", body: l.title, href: `/marketplace/${id}` });
    await notify(l.sellerUserId, { type: "id_market", title: "A dispute was decided against you", body: `${l.title}: no fee is charged. Repeated losses pause your selling.`, href: `/marketplace/${id}` });
  }
  return { data: { id, status: outcome === "for_seller" ? "sold" : "cancelled" } };
}

// ---------------- reading ----------------

export async function getListingView(id: string, viewerId: string | null, now = new Date()) {
  await settleListing(id, now);
  const l = await prisma.idListing.findUnique({
    where: { id },
    include: { media: { orderBy: { sortOrder: "asc" } }, bids: { orderBy: [{ amount: "desc" }, { createdAt: "asc" }] } },
  });
  if (!l) return null;
  const isSeller = viewerId === l.sellerUserId;
  const offer = l.saleType === "offer" ? await offerParties(l.organizerId, l.sellerUserId) : null;
  // A player's offer is private to the player and the organization it was sent to.
  if (offer && !isSeller && viewerId !== offer.orgUserId) return null;
  const isDealBuyer = !!viewerId && l.dealBuyerId === viewerId;
  // Not yet approved or turned down: only the seller (and later an admin) may see it.
  if (["pending_review", "rejected"].includes(l.status) && !isSeller) return null;

  const [game, org] = await Promise.all([
    prisma.game.findUnique({ where: { id: l.gameId }, select: { id: true, name: true } }),
    prisma.organizerProfile.findUnique({ where: { id: l.organizerId }, select: { orgName: true } }),
  ]);
  const labels = anonymousLabels(l.bids);
  const leaderId = l.bids[0]?.bidderId ?? null;
  const mine = viewerId ? l.bids.find((b) => b.bidderId === viewerId) : undefined;
  const auction = l.saleType === "auction";

  return {
    id: l.id,
    title: l.title,
    description: l.description,
    game,
    sellerName: offer ? offer.playerName : org?.orgName ?? "Seller",
    offer: offer
      ? { organization: org?.orgName ?? "Organization", isBuyer: viewerId === offer.orgUserId, asking: num(l.fixedPrice)!, counter: num(l.counterAmount), feePercent: num(l.feePercent)!, feeMin: num(l.feeMin)! }
      : null,
    saleType: l.saleType,
    status: l.status,
    currency: l.currency,
    fixedPrice: num(l.fixedPrice),
    media: l.media.map((m) => ({ kind: m.kind, url: m.url })),
    auction: auction
      ? {
          startPrice: num(l.startPrice)!,
          minIncrement: num(l.minIncrement)!,
          endsAt: l.endsAt,
          bidCount: l.bidCount,
          open: l.status === "active" && !!l.endsAt && l.endsAt > now && !isSeller,
          // Everyone sees the current bid. A signed-in bidder also sees their own best bid and how much more they need to lead.
          ...bidSummary({ current: num(l.currentBid), startPrice: num(l.startPrice)!, minIncrement: num(l.minIncrement)!, yourTop: num(mine?.amount), leaderId, viewerId }),
        }
      : null,
    viewer: {
      isSeller,
      isDealBuyer,
      // The seller's contact is shown only to the buyer who has the deal, and only once they have said yes.
      sellerContact: isDealBuyer && l.dealAcceptedAt ? l.sellerContact : null,
      needsAnswer: isDealBuyer && l.status === "awarded" && !l.dealAcceptedAt,
      dealExpiresAt: isDealBuyer || isSeller ? l.dealExpiresAt : null,
      handedOverAt: isDealBuyer || isSeller ? l.handedOverAt : null,
      confirmDueAt: isDealBuyer || isSeller ? l.confirmDueAt : null,
    },
    // What only the seller sees: every bid with the bidder's name, and the contact of the bidder being offered the account.
    seller: isSeller
      ? {
          deal: l.dealBuyerId ? { amount: num(l.dealAmount), buyerContact: l.dealBuyerContact, accepted: !!l.dealAcceptedAt, offeredAt: l.dealOfferedAt } : null,
          fee: l.feeAmount != null ? num(l.feeAmount) : feeFor(num(l.dealAmount) ?? num(l.fixedPrice) ?? num(l.currentBid) ?? 0, num(l.feePercent)!, num(l.feeMin)!),
          feePercent: num(l.feePercent),
          reviewNote: l.reviewNote,
          bids: await bidderList(l.bids),
        }
      : null,
    // A bidder never sees names: the public only gets "Bidder 1, 2, 3".
    ...(isSeller ? {} : { bidderLabel: mine ? labels.get(mine.bidderId) ?? null : null }),
  };
}

async function bidderList(bids: { bidderId: string; amount: Prisma.Decimal; offerState: string; createdAt: Date; contact: string }[]) {
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(bids.map((b) => b.bidderId))] } }, select: { id: true, displayName: true } });
  return bids.map((b) => ({
    bidder: users.find((u) => u.id === b.bidderId)?.displayName ?? "Bidder",
    amount: num(b.amount)!,
    offerState: b.offerState,
    at: b.createdAt,
    // Contact details only for the bidder the account is being offered to (or already accepted).
    contact: b.offerState === "offered" || b.offerState === "accepted" ? b.contact : null,
  }));
}

export async function listActiveListings(opts: { gameId?: string; saleType?: "fixed" | "auction"; take?: number } = {}, now = new Date()) {
  const rows = await prisma.idListing.findMany({
    where: { status: "active", ...(opts.gameId ? { gameId: opts.gameId } : {}), ...(opts.saleType ? { saleType: opts.saleType } : {}), OR: [{ saleType: "fixed" }, { endsAt: { gt: now } }] },
    orderBy: [{ endsAt: "asc" }, { createdAt: "desc" }],
    take: Math.min(opts.take ?? 30, 60),
    include: { media: { orderBy: { sortOrder: "asc" }, take: 1 } },
  });
  const games = await prisma.game.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.gameId))] } }, select: { id: true, name: true } });
  return rows.map((r) => ({
    id: r.id, title: r.title, gameName: games.find((g) => g.id === r.gameId)?.name ?? "", saleType: r.saleType, currency: r.currency,
    price: r.saleType === "fixed" ? num(r.fixedPrice) : num(r.currentBid) ?? num(r.startPrice), bidCount: r.bidCount, endsAt: r.endsAt, cover: r.media[0] ?? null,
  }));
}

export async function listMyListings(userId: string) {
  return prisma.idListing.findMany({ where: { sellerUserId: userId }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, title: true, saleType: true, status: true, currency: true, fixedPrice: true, currentBid: true, bidCount: true, endsAt: true, feeAmount: true, feeInvoiceId: true } });
}

export async function listMyBids(userId: string) {
  const bids = await prisma.idBid.findMany({ where: { bidderId: userId }, orderBy: { createdAt: "desc" }, take: 200, include: { listing: { select: { id: true, title: true, status: true, endsAt: true, currentBid: true, currency: true, dealBuyerId: true } } } });
  const seen = new Set<string>();
  return bids.filter((b) => (seen.has(b.listingId) ? false : (seen.add(b.listingId), true))).map((b) => ({
    listingId: b.listingId, title: b.listing.title, status: b.listing.status, endsAt: b.listing.endsAt, currency: b.listing.currency,
    yourBid: num(b.amount), currentBid: num(b.listing.currentBid), youAreLeading: num(b.amount) === num(b.listing.currentBid), offeredToYou: b.listing.dealBuyerId === userId && b.listing.status === "awarded",
  }));
}

/** Admin: listings waiting for review and disputes waiting for a decision. */
export async function listForAdmin() {
  const [pending, disputed] = await Promise.all([
    prisma.idListing.findMany({ where: { status: "pending_review" }, orderBy: { createdAt: "asc" }, take: 100, include: { media: { orderBy: { sortOrder: "asc" } } } }),
    prisma.idListing.findMany({ where: { status: "disputed" }, orderBy: { disputeOpenedAt: "asc" }, take: 100, include: { media: { take: 1 } } }),
  ]);
  return { pending, disputed };
}

/** Sweep: settle everything that has come due, and bill any fee whose invoice couldn't be made at the time. */
export async function runIdMarketJobs(now = new Date()) {
  const due = await prisma.idListing.findMany({
    where: { OR: [{ status: "active", saleType: "auction", endsAt: { lte: now } }, { status: { in: ["reserved", "awarded"] }, OR: [{ dealExpiresAt: { lte: now } }, { confirmDueAt: { lte: now } }] }] },
    select: { id: true },
    take: 500,
  });
  for (const d of due) await settleListing(d.id, now);
  const unbilled = await prisma.idListing.findMany({ where: { status: "sold", feeInvoiceId: null, feeVoidedAt: null, feeAmount: { gt: 0 } }, select: { id: true }, take: 200 });
  for (const u of unbilled) await issueFeeInvoice(u.id);
  return { settled: due.length, billed: unbilled.length };
}

/** Accounts this person is buying or bought, including fixed-price ones, which have no bid row. */
export async function listMyPurchases(userId: string) {
  return prisma.idListing.findMany({
    where: { dealBuyerId: userId, status: { in: ["reserved", "awarded", "disputed", "sold"] } },
    orderBy: { dealOfferedAt: "desc" }, take: 100,
    select: { id: true, title: true, status: true, currency: true, dealAmount: true },
  });
}

// ---------------- a player selling to one organization ----------------

async function offerParties(organizerId: string, playerId: string) {
  const [org, player] = await Promise.all([
    prisma.organizerProfile.findUnique({ where: { id: organizerId }, select: { userId: true } }),
    prisma.user.findUnique({ where: { id: playerId }, select: { displayName: true } }),
  ]);
  return { orgUserId: org?.userId ?? "", playerName: player?.displayName ?? "Player" };
}

/** Organizations that meet the same bar as sellers, so a player can offer them an account. */
export async function listOfferOrganizations(viewerId: string) {
  const orgs = await prisma.organizerProfile.findMany({ where: { userId: { not: viewerId }, identity: { status: "approved" } }, select: { id: true, userId: true, orgName: true }, orderBy: { orgName: "asc" }, take: 200 });
  const ok = await Promise.all(orgs.map((o) => sellerEligibility(o.userId)));
  return orgs.filter((_, i) => ok[i].ok).map((o) => ({ id: o.id, name: o.orgName }));
}

export async function createOffer(userId: string, input: ListingInput & { organizerId?: unknown }, now = new Date()): Promise<Fail | { data: { id: string } }> {
  const blocked = await buyerEligibility(userId, now);
  if (blocked) return blocked;
  const org = typeof input.organizerId === "string" ? await prisma.organizerProfile.findUnique({ where: { id: input.organizerId }, select: { id: true, userId: true } }) : null;
  if (!org || org.userId === userId || !(await sellerEligibility(org.userId, now)).ok) return fail("organization_unavailable", "That organization can't take offers right now.", 400);
  const mediaHost = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname : null;
  const clean = cleanListing({ ...input, saleType: "fixed" }, mediaHost);
  if (!clean.ok) return fail("validation_error", clean.message, 400);
  const d = clean.data;
  if (!(await prisma.game.findFirst({ where: { id: d.gameId, isApproved: true, allowIdSales: true }, select: { id: true } }))) return fail("game_not_allowed", "Accounts of that game can't be sold here.", 400);
  const lost = await prisma.idListing.count({ where: { sellerUserId: userId, disputeOutcome: "for_buyer", disputeResolvedAt: { gte: new Date(now.getTime() - SELLER_LOSS_DAYS * DAY) } } });
  if (lost >= SELLER_LOSS_LIMIT) return fail("seller_blocked", "Your selling is paused after disputes decided against you. Contact support.", 403);
  const open = await prisma.idListing.count({ where: { sellerUserId: userId, status: { in: ["negotiating", "reserved", "disputed"] } } });
  if (open >= MAX_OPEN_LISTINGS) return fail("too_many_listings", `You can have ${MAX_OPEN_LISTINGS} open offers at once.`);
  const settings = await getMarketSettings();
  const l = await prisma.idListing.create({
    data: {
      sellerUserId: userId, organizerId: org.id, gameId: d.gameId, title: d.title, description: d.description,
      saleType: "offer", status: "negotiating", currency: d.currency, fixedPrice: d.fixedPrice, sellerContact: d.sellerContact,
      feePercent: settings.feePercent, feeMin: settings.feeMin,
      media: { create: d.media.map((m, i) => ({ kind: m.kind, url: m.url, sortOrder: i })) },
    },
  });
  await notify(org.userId, { type: "id_market", title: "A player wants to sell you an account", body: l.title, href: `/marketplace/${l.id}` });
  return { data: { id: l.id } };
}

/** The organization accepts, counters or rejects; the player accepts a counter. Agreeing locks the price. */
export async function answerOffer(userId: string, id: string, input: { action?: unknown; amount?: unknown; contact?: unknown }, now = new Date()): Promise<Fail | { data: { id: string } }> {
  const l = await prisma.idListing.findUnique({ where: { id } });
  const parties = l && l.saleType === "offer" ? await offerParties(l.organizerId, l.sellerUserId) : null;
  const isOrg = parties?.orgUserId === userId;
  if (!l || !parties || (!isOrg && l.sellerUserId !== userId)) return fail("not_found", "Offer not found.", 404);
  if (l.status !== "negotiating") return fail("not_allowed", "This offer is already closed.");
  const other = isOrg ? l.sellerUserId : parties.orgUserId;
  const tell = (title: string) => notify(other, { type: "id_market", title, body: l.title, href: `/marketplace/${id}` });
  // Matching on the amounts too means nobody can accept a price that changed while they were looking at it.
  const where = { id, status: "negotiating" as const, counterAmount: l.counterAmount };
  const changed = fail("changed", "This offer just changed. Check it again.");

  if (isOrg && input.action === "reject") {
    if ((await prisma.idListing.updateMany({ where, data: { status: "rejected" } })).count !== 1) return changed;
    await tell("Your offer was turned down");
    return { data: { id } };
  }

  let price = l.counterAmount;
  let contact = l.dealBuyerContact;
  if (isOrg) {
    const elig = await sellerEligibility(userId, now);
    if (!elig.ok) return fail(elig.reason, elig.message, 403);
    contact = cleanContact(input.contact);
    if (!contact) return fail("contact_required", "Add how the player can reach you.", 400);
    if (input.action === "counter") {
      const amount = Math.round(Number(input.amount) * 100) / 100;
      if (!(amount > 0 && amount < 1e10)) return fail("validation_error", "Enter your counter-offer.", 400);
      if ((await prisma.idListing.updateMany({ where, data: { counterAmount: amount, dealBuyerContact: contact } })).count !== 1) return changed;
      await tell("The organization made a counter-offer");
      return { data: { id } };
    }
    if (input.action !== "accept") return fail("invalid_action", "Unknown action.", 400);
    price = l.fixedPrice;
  } else {
    if (input.action !== "accept" || !price || !contact) return fail("not_allowed", "There is no counter-offer to accept.");
    if (num(price) !== Number(input.amount)) return changed;
    const blocked = await buyerEligibility(userId, now);
    if (blocked) return blocked;
  }
  const claimed = await prisma.idListing.updateMany({
    where,
    data: { status: "reserved", dealBuyerId: parties.orgUserId, dealAmount: price, dealBuyerContact: contact, dealOfferedAt: now, dealAcceptedAt: now, dealExpiresAt: hoursFrom(now, DEAL_HOURS) },
  });
  if (claimed.count !== 1) return changed;
  await tell("Price agreed: see the contact and hand-over steps");
  return { data: { id } };
}

/** Player offers still waiting on this organization (or on the player's answer to its counter). */
export async function listOffersToMe(userId: string) {
  const org = await prisma.organizerProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!org) return [];
  return prisma.idListing.findMany({ where: { organizerId: org.id, saleType: "offer", status: "negotiating" }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, title: true, fixedPrice: true, currency: true } });
}
