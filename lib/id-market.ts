// Game ID marketplace rules (pure, no database). Verified organizers list a game account at a fixed price or as an
// auction. The platform never holds money: buyer and seller deal directly, the platform records the sale and bills the
// seller a fee. Everything here is a rule the service enforces.

import { isSupportedCurrency } from "@/lib/money";

export const RESERVE_HOURS = 24; //      fixed price: how long a reserved account is held for one buyer
export const OFFER_HOURS = 24; //        auction: how long a bidder has to respond when offered the account
export const DEAL_HOURS = 24; //         after the buyer says yes: time for the seller to hand the account over (the seller can extend once)
export const CONFIRM_DAYS = 3; //        after hand-over: the buyer confirms receipt, or silence counts as received
export const ANTI_SNIPE_MINUTES = 5; //  a bid in the last 5 minutes leaves 5 minutes on the clock
export const MAX_EXTENSIONS = 24;
export const MIN_AUCTION_HOURS = 1;
export const MAX_AUCTION_HOURS = 14 * 24;
export const STRIKE_LIMIT = 3; //        strikes in STRIKE_DAYS stop a buyer from bidding or buying
export const STRIKE_DAYS = 90;
export const SELLER_LOSS_LIMIT = 2; //   disputes lost in SELLER_LOSS_DAYS stop a seller from listing
export const SELLER_LOSS_DAYS = 180;
export const MAX_OPEN_LISTINGS = 20;
export const MAX_IMAGES = 10;
export const MAX_VIDEOS = 1;

const HOUR = 3_600_000;
export const hoursFrom = (d: Date, h: number) => new Date(d.getTime() + h * HOUR);

export const round2 = (n: number) => Math.round(n * 100) / 100;

// ---------------- the fee ----------------

/** The platform's fee on a completed sale: a percentage, never below the minimum, never more than the price itself. */
export function feeFor(price: number, percent: number, minFee: number): number {
  if (!(price > 0)) return 0;
  return round2(Math.min(price, Math.max(minFee, (price * percent) / 100)));
}

// ---------------- making a listing ----------------

export interface ListingInput {
  gameId?: unknown;
  title?: unknown;
  description?: unknown;
  saleType?: unknown;
  currency?: unknown;
  fixedPrice?: unknown;
  startPrice?: unknown;
  minIncrement?: unknown;
  durationHours?: unknown;
  sellerContact?: unknown;
  media?: unknown;
}

export interface CleanListing {
  gameId: string;
  title: string;
  description: string;
  saleType: "fixed" | "auction";
  currency: string;
  fixedPrice: number | null;
  startPrice: number | null;
  minIncrement: number | null;
  durationHours: number | null;
  sellerContact: string;
  media: { kind: "image" | "video"; url: string }[];
}

const money = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) return null;
  return Math.abs(Math.round(n * 100) - n * 100) > 1e-6 ? null : n;
};

/**
 * Where a picture or video may come from: our own storage (https), nowhere else. Plain http is accepted only when our
 * storage itself is on this machine (local development).
 */
export function isMediaUrl(u: unknown, allowedHost?: string | null): u is string {
  if (typeof u !== "string" || u.length > 600) return false;
  try {
    const url = new URL(u);
    const local = allowedHost === "localhost" || allowedHost === "127.0.0.1";
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return false;
    if (url.username || url.password) return false;
    return allowedHost ? url.hostname === allowedHost : true;
  } catch {
    return false;
  }
}

export function cleanListing(input: ListingInput, allowedMediaHost?: string | null): { ok: true; data: CleanListing } | { ok: false; message: string } {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (title.length < 3 || title.length > 100) return { ok: false, message: "Give the listing a title of 3 to 100 characters." };
  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (description.length < 10 || description.length > 4000) return { ok: false, message: "Describe the account in 10 to 4000 characters (rank, level, items, region, what's included)." };
  if (typeof input.gameId !== "string" || !input.gameId) return { ok: false, message: "Choose the game." };
  if (input.saleType !== "fixed" && input.saleType !== "auction") return { ok: false, message: "Choose a fixed price or an auction." };
  const currency = typeof input.currency === "string" ? input.currency.toUpperCase() : "";
  if (!isSupportedCurrency(currency)) return { ok: false, message: "Choose a supported currency." };
  const contact = typeof input.sellerContact === "string" ? input.sellerContact.trim() : "";
  if (contact.length < 5 || contact.length > 120) return { ok: false, message: "Add how a buyer can reach you (a WhatsApp number, for example). Only the buyer you deal with sees it." };

  const list = Array.isArray(input.media) ? input.media : [];
  const media: CleanListing["media"] = [];
  for (const m of list) {
    const kind = (m as { kind?: unknown })?.kind;
    const url = (m as { url?: unknown })?.url;
    if ((kind !== "image" && kind !== "video") || !isMediaUrl(url, allowedMediaHost)) return { ok: false, message: "A picture or video wasn't uploaded properly. Upload it again." };
    media.push({ kind, url });
  }
  if (media.length === 0) return { ok: false, message: "Add at least one picture or video of the account." };
  if (media.filter((m) => m.kind === "image").length > MAX_IMAGES) return { ok: false, message: `Up to ${MAX_IMAGES} pictures.` };
  if (media.filter((m) => m.kind === "video").length > MAX_VIDEOS) return { ok: false, message: `Up to ${MAX_VIDEOS} video.` };

  const base = { gameId: input.gameId, title, description, currency, sellerContact: contact, media };
  if (input.saleType === "fixed") {
    const price = money(input.fixedPrice);
    if (price == null) return { ok: false, message: "Enter the price (more than zero, at most two decimals)." };
    return { ok: true, data: { ...base, saleType: "fixed", fixedPrice: price, startPrice: null, minIncrement: null, durationHours: null } };
  }
  const start = money(input.startPrice);
  if (start == null) return { ok: false, message: "Enter the starting price." };
  const inc = money(input.minIncrement);
  if (inc == null) return { ok: false, message: "Enter the smallest amount a bid must rise by (for example 0.50 or 1)." };
  if (inc > start) return { ok: false, message: "The minimum raise can't be more than the starting price." };
  const hours = typeof input.durationHours === "number" ? input.durationHours : Number(input.durationHours);
  if (!Number.isFinite(hours) || hours < MIN_AUCTION_HOURS || hours > MAX_AUCTION_HOURS || Math.abs(hours * 4 - Math.round(hours * 4)) > 1e-9) {
    return { ok: false, message: `An auction lasts from ${MIN_AUCTION_HOURS} hour to ${MAX_AUCTION_HOURS / 24} days.` };
  }
  return { ok: true, data: { ...base, saleType: "auction", fixedPrice: null, startPrice: start, minIncrement: inc, durationHours: hours } };
}

// ---------------- bidding ----------------

/** The smallest bid that is allowed right now: the starting price, or the current bid plus the minimum raise. */
export function nextMinimumBid(current: number | null, startPrice: number, minIncrement: number): number {
  return current == null ? round2(startPrice) : round2(current + minIncrement);
}

export type BidCheck = { ok: true } | { ok: false; error: "bid_too_low" | "already_leading" | "bad_amount"; minimum: number };

export function checkBid(args: { amount: unknown; current: number | null; startPrice: number; minIncrement: number; leaderId: string | null; bidderId: string }): BidCheck {
  const minimum = nextMinimumBid(args.current, args.startPrice, args.minIncrement);
  const amount = money(args.amount);
  if (amount == null) return { ok: false, error: "bad_amount", minimum };
  if (args.leaderId === args.bidderId) return { ok: false, error: "already_leading", minimum };
  if (amount + 1e-9 < minimum) return { ok: false, error: "bid_too_low", minimum };
  return { ok: true };
}

/** What a viewer sees: the current bid, their own best bid, and how much more they would need to bid to lead. */
export function bidSummary(args: { current: number | null; startPrice: number; minIncrement: number; yourTop: number | null; leaderId: string | null; viewerId: string | null }) {
  const minNext = nextMinimumBid(args.current, args.startPrice, args.minIncrement);
  const leading = !!args.viewerId && args.leaderId === args.viewerId;
  return {
    currentBid: args.current,
    minNext,
    yourTop: args.yourTop,
    youAreLeading: leading,
    // The least they would have to ADD to their own bid to be allowed to lead again.
    needToAdd: leading ? 0 : round2(Math.max(0, minNext - (args.yourTop ?? 0))),
  };
}

/** A bid placed in the last minutes keeps the auction open for a few more, so nobody can win by timing alone. */
export function extendedEnd(endsAt: Date, now: Date, extensions: number): Date | null {
  if (extensions >= MAX_EXTENSIONS) return null;
  const left = endsAt.getTime() - now.getTime();
  if (left > ANTI_SNIPE_MINUTES * 60_000) return null;
  return new Date(now.getTime() + ANTI_SNIPE_MINUTES * 60_000);
}

export interface BidRow { id: string; bidderId: string; amount: number; createdAt: Date; offerState: string }

/**
 * Who is offered the account next after an auction ends (or after someone doesn't respond): each bidder counted once at
 * their highest bid, highest first (the earlier bid wins a tie), skipping anyone who has already been offered it.
 */
export function offerOrder(bids: BidRow[]): BidRow[] {
  const best = new Map<string, BidRow>();
  const done = new Set(bids.filter((b) => b.offerState !== "none").map((b) => b.bidderId));
  for (const b of bids) {
    const cur = best.get(b.bidderId);
    if (!cur || b.amount > cur.amount || (b.amount === cur.amount && b.createdAt < cur.createdAt)) best.set(b.bidderId, b);
  }
  return [...best.values()].filter((b) => !done.has(b.bidderId)).sort((a, b) => b.amount - a.amount || a.createdAt.getTime() - b.createdAt.getTime());
}

/** Bidders are shown to the public as "Bidder 1", "Bidder 2"... in the order they first bid. Names stay private. */
export function anonymousLabels(bids: { bidderId: string; createdAt: Date }[]): Map<string, string> {
  const order = [...bids].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const out = new Map<string, string>();
  for (const b of order) if (!out.has(b.bidderId)) out.set(b.bidderId, `Bidder ${out.size + 1}`);
  return out;
}

export function isBlockedByStrikes(strikeDates: Date[], now: Date): boolean {
  const since = now.getTime() - STRIKE_DAYS * 24 * HOUR;
  return strikeDates.filter((d) => d.getTime() >= since).length >= STRIKE_LIMIT;
}
