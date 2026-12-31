// Pure checks for lib/id-market.ts (no database). Run: npx tsx scripts/id-market-test.ts
import { feeFor, cleanListing, nextMinimumBid, checkBid, bidSummary, extendedEnd, offerOrder, anonymousLabels, isBlockedByStrikes, isMediaUrl, type BidRow } from "../lib/id-market";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };

// ---- fee
ok("5% of 100 is 5", feeFor(100, 5, 1) === 5);
ok("a small sale pays the minimum", feeFor(5, 5, 1) === 1);
ok("the fee is never more than the price", feeFor(0.5, 5, 1) === 0.5);
ok("rounding to cents", feeFor(33.33, 5, 1) === 1.67);
ok("no price, no fee", feeFor(0, 5, 1) === 0);

// ---- listings
const img = { kind: "image", url: "https://cdn.test/a.png" };
const base = { gameId: "g", title: "Conqueror account", description: "Season 30 conqueror, 40 mythic items", currency: "usd", sellerContact: "+92 300 1234567", media: [img] };
const fixed = cleanListing({ ...base, saleType: "fixed", fixedPrice: "120.50" });
ok("a fixed listing is accepted and the currency is upper-cased", fixed.ok && fixed.data.fixedPrice === 120.5 && fixed.data.currency === "USD" && fixed.data.startPrice === null);
const auc = cleanListing({ ...base, saleType: "auction", startPrice: 5, minIncrement: 0.5, durationHours: 24 });
ok("an auction listing is accepted", auc.ok && auc.data.startPrice === 5 && auc.data.minIncrement === 0.5 && auc.data.durationHours === 24);
ok("title and description are required", !cleanListing({ ...base, title: " ", saleType: "fixed", fixedPrice: 5 }).ok && !cleanListing({ ...base, description: "short", saleType: "fixed", fixedPrice: 5 }).ok);
ok("at least one picture or video is required", !cleanListing({ ...base, media: [], saleType: "fixed", fixedPrice: 5 }).ok);
ok("media must be https", !cleanListing({ ...base, media: [{ kind: "image", url: "http://x.test/a.png" }], saleType: "fixed", fixedPrice: 5 }).ok && !isMediaUrl("javascript:alert(1)") && !isMediaUrl("https://u:p@x.test/a.png"));
ok("plain http is accepted only when our own storage is local (development)", isMediaUrl("http://127.0.0.1:54321/a.png", "127.0.0.1") && !isMediaUrl("http://cdn.test/a.png", "cdn.test") && !isMediaUrl("http://evil.test/a.png", "127.0.0.1"));
ok("media must come from our own storage when a host is set", !isMediaUrl("https://evil.test/a.png", "cdn.test") && isMediaUrl("https://cdn.test/a.png", "cdn.test"));
ok("more than 10 pictures or 2 videos are refused", !cleanListing({ ...base, media: Array.from({ length: 11 }, () => img), saleType: "fixed", fixedPrice: 5 }).ok && !cleanListing({ ...base, media: [{ kind: "video", url: "https://cdn.test/a.mp4" }, { kind: "video", url: "https://cdn.test/b.mp4" }], saleType: "fixed", fixedPrice: 5 }).ok);
ok("a video alone is enough", cleanListing({ ...base, media: [{ kind: "video", url: "https://cdn.test/a.mp4" }], saleType: "fixed", fixedPrice: 5 }).ok);
ok("a bad price or currency is refused", !cleanListing({ ...base, saleType: "fixed", fixedPrice: 0 }).ok && !cleanListing({ ...base, saleType: "fixed", fixedPrice: 1.234 }).ok && !cleanListing({ ...base, currency: "XXX", saleType: "fixed", fixedPrice: 5 }).ok);
ok("a contact for the buyer is required", !cleanListing({ ...base, sellerContact: "x", saleType: "fixed", fixedPrice: 5 }).ok);
ok("auction: raise can't be more than the start price", !cleanListing({ ...base, saleType: "auction", startPrice: 5, minIncrement: 6, durationHours: 24 }).ok);
ok("auction: 12h, 24h and 30-minute steps are fine; 30 minutes and 20 days are not", cleanListing({ ...base, saleType: "auction", startPrice: 5, minIncrement: 1, durationHours: 12 }).ok && cleanListing({ ...base, saleType: "auction", startPrice: 5, minIncrement: 1, durationHours: 1.5 }).ok && !cleanListing({ ...base, saleType: "auction", startPrice: 5, minIncrement: 1, durationHours: 0.5 }).ok && !cleanListing({ ...base, saleType: "auction", startPrice: 5, minIncrement: 1, durationHours: 480 }).ok);

// ---- bidding
ok("the first bid may be the starting price", nextMinimumBid(null, 5, 0.5) === 5);
ok("after a bid the minimum is the bid plus the raise", nextMinimumBid(7, 5, 0.5) === 7.5);
ok("a bid below the minimum is refused", (checkBid({ amount: 7.25, current: 7, startPrice: 5, minIncrement: 0.5, leaderId: "a", bidderId: "b" }) as { error?: string }).error === "bid_too_low");
ok("a bid equal to the minimum is accepted", checkBid({ amount: 7.5, current: 7, startPrice: 5, minIncrement: 0.5, leaderId: "a", bidderId: "b" }).ok);
ok("the current leader can't outbid themself", (checkBid({ amount: 20, current: 7, startPrice: 5, minIncrement: 0.5, leaderId: "a", bidderId: "a" }) as { error?: string }).error === "already_leading");
ok("junk amounts are refused", (checkBid({ amount: "abc", current: null, startPrice: 5, minIncrement: 1, leaderId: null, bidderId: "a" }) as { error?: string }).error === "bad_amount");
const s1 = bidSummary({ current: 7, startPrice: 5, minIncrement: 0.5, yourTop: 6, leaderId: "x", viewerId: "me" });
ok("a viewer sees how much to ADD: bid 6, current 7, raise 0.5 -> add 1.50", s1.minNext === 7.5 && s1.needToAdd === 1.5 && !s1.youAreLeading);
ok("the leader needs to add nothing", bidSummary({ current: 7, startPrice: 5, minIncrement: 0.5, yourTop: 7, leaderId: "me", viewerId: "me" }).needToAdd === 0);
ok("someone who hasn't bid needs the full minimum", bidSummary({ current: 7, startPrice: 5, minIncrement: 0.5, yourTop: null, leaderId: "x", viewerId: "me" }).needToAdd === 7.5);

// ---- anti-sniping
const end = new Date("2026-12-20T12:00:00Z");
ok("a bid with plenty of time left changes nothing", extendedEnd(end, new Date("2026-12-20T11:00:00Z"), 0) === null);
ok("a bid in the last 5 minutes leaves 5 minutes", extendedEnd(end, new Date("2026-12-20T11:58:00Z"), 0)?.toISOString() === "2026-12-20T12:03:00.000Z");
ok("it stops extending after the cap", extendedEnd(end, new Date("2026-12-20T11:58:00Z"), 24) === null);

// ---- who is offered the account
const b = (id: string, bidder: string, amount: number, min: number, offerState = "none"): BidRow => ({ id, bidderId: bidder, amount, createdAt: new Date(Date.UTC(2026, 11, 20, 10, min)), offerState });
const bids = [b("1", "A", 6, 0), b("2", "B", 7, 1), b("3", "A", 8, 2), b("4", "C", 8, 3), b("5", "B", 9, 4), b("6", "A", 9.5, 5)];
ok("each bidder counts once at their highest bid, highest first", offerOrder(bids).map((x) => x.bidderId).join("") === "ABC".replace("ABC", "ABC") && offerOrder(bids).map((x) => `${x.bidderId}${x.amount}`).join() === "A9.5,B9,C8");
ok("a tie goes to whoever bid first", offerOrder([b("1", "A", 8, 5), b("2", "B", 8, 1)]).map((x) => x.bidderId).join("") === "BA");
ok("someone already offered the account is skipped", offerOrder([...bids.filter((x) => x.bidderId !== "A"), { ...b("7", "A", 9.5, 5), offerState: "expired" }]).map((x) => x.bidderId).join("") === "BC");
ok("nobody left means nobody to offer", offerOrder([]).length === 0);
ok("the public sees 'Bidder 1, 2, 3' in order of first bid, never names", [...anonymousLabels(bids).entries()].map(([k, v]) => `${k}=${v}`).join() === "A=Bidder 1,B=Bidder 2,C=Bidder 3");

// ---- strikes
const now = new Date("2026-12-20T00:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * 86_400_000);
ok("3 strikes in 90 days block", isBlockedByStrikes([ago(1), ago(30), ago(80)], now));
ok("2 strikes don't", !isBlockedByStrikes([ago(1), ago(30)], now));
ok("old strikes expire", !isBlockedByStrikes([ago(1), ago(30), ago(95)], now));

console.log(fails === 0 ? "\nAll checks passed." : `\n${fails} check(s) failed.`);
process.exit(fails === 0 ? 0 : 1);
