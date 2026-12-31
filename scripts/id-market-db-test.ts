// Game ID marketplace end to end, against a real database: who may sell and buy, a fixed-price account sold exactly once
// (even when many people click Buy together), bidding rules and what each viewer sees, the auction ending and the account
// being offered to the next bidder when the winner doesn't respond, hand-over and confirmation, the fee invoice,
// disputes, strikes, and the controls an admin has.
// Needs a Postgres with all migrations applied (see phase8-1-test.ts).
import { prisma } from "../lib/prisma";
import {
  acceptOffer, cancelListing, confirmReceived, createListing, extendDeal, getListingView, getMarketSettings, listActiveListings, markHandedOver,
  openDispute, placeBid, resolveDispute, reviewListing, runIdMarketJobs, sellerEligibility, setGameIdSales, settleListing, skipBidder, buyFixed, updateMarketSettings,
} from "../lib/services/id-market";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };
const err = (r: unknown) => (r && typeof r === "object" && "error" in r ? (r as { error: string }).error : null);
const HOUR = 3_600_000;
const at = (base: Date, hours: number) => new Date(base.getTime() + hours * HOUR);
const base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://cdn.test";
const img = { kind: "image", url: `${base}/storage/v1/object/public/listing-media/a.png` };
const CONTACT = "+92 300 1234567";

async function main() {
  const names = ["admin", "seller", "freeorg", "noid", "b1", "b2", "b3", "b4", "b5", "b6", "kid", "plain", "badguy"];
  await prisma.user.createMany({ data: names.map((u) => ({ id: u, email: `${u}@x.com`, displayName: `Name ${u}`, isAdmin: u === "admin" })) });
  for (const u of ["b1", "b2", "b3", "b4", "b5", "b6", "badguy"]) await prisma.playerProfile.create({ data: { userId: u, firstName: u, lastName: "x", birthDate: new Date("1995-01-01") } });
  await prisma.playerProfile.create({ data: { userId: "seller", firstName: "s", lastName: "x", birthDate: new Date("1990-01-01") } });
  await prisma.playerProfile.create({ data: { userId: "kid", firstName: "k", lastName: "x", birthDate: new Date("2012-01-01") } });
  await prisma.plan.upsert({ where: { code: "organizer_mkt_test" }, update: {}, create: { code: "organizer_mkt_test", audience: "organizer", name: "Mkt test", isPaid: true, limits: {} } });
  const mkOrg = (userId: string, planCode: string) => prisma.organizerProfile.create({ data: { userId, orgName: `Org ${userId}`, planCode } });
  const org = await mkOrg("seller", "organizer_mkt_test");
  await mkOrg("freeorg", "organizer_free");
  const noidOrg = await mkOrg("noid", "organizer_mkt_test");
  await prisma.identityVerification.create({ data: { organizerId: org.id, status: "approved", docType: "nic", over18Confirmed: true, validUntil: new Date(Date.now() + 365 * 24 * HOUR) } });
  const pubg = await prisma.game.create({ data: { name: "ID Game", isApproved: true, allowIdSales: true } });
  const closed = await prisma.game.create({ data: { name: "No ID Sales Game", isApproved: true } });
  const fixedInput = (o: object = {}) => ({ gameId: pubg.id, title: "Conqueror account S30", description: "Conqueror, 40 mythic items, level 70", saleType: "fixed", currency: "USD", fixedPrice: 120, sellerContact: CONTACT, media: [img], ...o });
  const aucInput = (o: object = {}) => ({ gameId: pubg.id, title: "Rare ID 777", description: "Very rare numeric ID with old skins", saleType: "auction", currency: "USD", startPrice: 5, minIncrement: 0.5, durationHours: 24, sellerContact: CONTACT, media: [img], ...o });
  const newListing = async (input: object, approve = true) => {
    const c = await createListing("seller", input);
    if ("error" in c) throw new Error(`createListing failed: ${c.error} ${c.message}`);
    if (approve) await reviewListing("admin", c.data.id, true);
    return c.data.id;
  };

  // ---------- the switch and who may sell ----------
  ok("the marketplace is OFF by default", (await getMarketSettings()).enabled === false && err(await createListing("seller", fixedInput())) === "market_off");
  ok("the fee setting is validated", err(await updateMarketSettings({ feePercent: 50 })) === "validation_error" && err(await updateMarketSettings({ feeMin: -1 })) === "validation_error");
  ok("an admin switches it on with a 5% fee and a $1 minimum", "data" in (await updateMarketSettings({ enabled: true, needsReview: true, feePercent: 5, feeMin: 1 })));
  ok("a player who isn't an organizer can't sell", (await sellerEligibility("b1")) .ok === false && err(await createListing("b1", fixedInput())) === "not_organizer");
  ok("an organizer on the free plan can't sell", err(await createListing("freeorg", fixedInput())) === "paid_plan_required");
  ok("a paid organizer without a verified identity can't sell", err(await createListing("noid", fixedInput())) === "identity_required");
  void noidOrg;
  ok("a game an admin hasn't allowed can't be listed", err(await createListing("seller", fixedInput({ gameId: closed.id }))) === "game_not_allowed");
  ok("a picture hosted somewhere else is refused", err(await createListing("seller", fixedInput({ media: [{ kind: "image", url: "https://evil.test/a.png" }] }))) === "validation_error");
  ok("title, description and a picture or video are required", err(await createListing("seller", fixedInput({ title: " " }))) === "validation_error" && err(await createListing("seller", fixedInput({ description: "short" }))) === "validation_error" && err(await createListing("seller", fixedInput({ media: [] }))) === "validation_error");
  ok("an admin can allow a game for ID sales", "data" in (await setGameIdSales(closed.id, true)) && err(await createListing("seller", fixedInput({ gameId: closed.id }))) === null);
  await setGameIdSales(closed.id, false);

  // ---------- review ----------
  const c1 = await createListing("seller", fixedInput());
  const id1 = (c1 as { data: { id: string } }).data.id;
  ok("a new listing waits for review", (c1 as { data: { status: string } }).data.status === "pending_review");
  ok("nobody else can see it, and it isn't listed", (await getListingView(id1, "b1")) === null && (await listActiveListings()).length === 0 && (await getListingView(id1, "seller")) !== null);
  ok("a rejection needs a reason", err(await reviewListing("admin", id1, false)) === "validation_error");
  ok("an admin approves it", "data" in (await reviewListing("admin", id1, true)) && err(await reviewListing("admin", id1, true)) === "already_decided");
  ok("now it is listed", (await listActiveListings()).some((l) => l.id === id1));

  // ---------- fixed price: sold exactly once ----------
  ok("a minor can't buy", err(await buyFixed("kid", id1, CONTACT)) === "adult_required");
  ok("someone with no date of birth can't buy", err(await buyFixed("plain", id1, CONTACT)) === "adult_required");
  ok("the seller can't buy their own listing", err(await buyFixed("seller", id1, CONTACT)) === "own_listing");
  ok("a buyer must leave a contact", err(await buyFixed("b1", id1, "x")) === "contact_required");
  const race = await Promise.all(["b1", "b2", "b3", "b4", "b5", "b6"].map((u) => buyFixed(u, id1, `+92 300 000000${u.slice(1)}`)));
  const winners = race.filter((r) => "data" in r);
  ok("six people click Buy at the same moment: exactly ONE gets the account", winners.length === 1 && race.filter((r) => err(r) === "unavailable").length === 5);
  const buyer = ["b1", "b2", "b3", "b4", "b5", "b6"][race.findIndex((r) => "data" in r)];
  const lst = await prisma.idListing.findUnique({ where: { id: id1 } });
  ok("it is reserved for that one buyer at the listed price", lst?.status === "reserved" && lst.dealBuyerId === buyer && Number(lst.dealAmount) === 120);
  ok("the winner got the seller's contact", (winners[0] as { data: { sellerContact: string } }).data.sellerContact === CONTACT);
  const other = ["b1", "b2", "b3", "b4", "b5", "b6"].find((u) => u !== buyer)!;
  ok("nobody else is ever shown the seller's contact", JSON.stringify(await getListingView(id1, other)).includes(CONTACT) === false && JSON.stringify(await getListingView(id1, null)).includes(CONTACT) === false);
  ok("the buyer's own page shows it", (await getListingView(id1, buyer))!.viewer.sellerContact === CONTACT);
  ok("the seller sees the buyer's contact, the public doesn't", (await getListingView(id1, "seller"))!.seller?.deal?.buyerContact?.startsWith("+92") === true && JSON.stringify(await getListingView(id1, other)).includes("+92 300 000000") === false);
  ok("it is no longer for sale", !(await listActiveListings()).some((l) => l.id === id1));

  // ---------- hand-over, confirmation, the fee ----------
  ok("only the seller can mark it handed over", err(await markHandedOver(buyer, id1)) === "not_found" && "data" in (await markHandedOver("seller", id1)));
  ok("only the buyer can confirm", err(await confirmReceived(other, id1)) === "not_found");
  ok("the buyer confirms it works", "data" in (await confirmReceived(buyer, id1)));
  const sold = await prisma.idListing.findUnique({ where: { id: id1 } });
  ok("it is sold, with a 5% fee of $6", sold?.status === "sold" && Number(sold.feeAmount) === 6);
  const inv = sold?.feeInvoiceId ? await prisma.invoice.findUnique({ where: { id: sold.feeInvoiceId }, include: { lines: true } }) : null;
  ok("a fee invoice was issued to the seller's organization for $6", inv?.source === "marketplace_fee" && inv.organizerId === org.id && inv.currency === "USD" && Number(inv.subtotal) === 6 && inv.status === "unpaid" && inv.lines.length === 1);
  ok("confirming twice does not bill twice", err(await confirmReceived(buyer, id1)) !== null && (await prisma.invoice.count({ where: { organizerId: org.id, source: "marketplace_fee" } })) === 1);

  // ---------- reservations that go nowhere ----------
  const id2 = await newListing(fixedInput({ title: "Second account", fixedPrice: 4 }));
  const t0 = new Date();
  await buyFixed("b1", id2, CONTACT, t0);
  ok("a reserved account is held for 24 hours", err(await buyFixed("b2", id2, CONTACT, at(t0, 5))) === "unavailable");
  await settleListing(id2, at(t0, 25));
  const released = await prisma.idListing.findUnique({ where: { id: id2 } });
  ok("if the seller never hands it over in time it is released for sale again", released?.status === "active" && released.dealBuyerId === null);
  ok("and another buyer can now have it", "data" in (await buyFixed("b2", id2, CONTACT, at(t0, 26))));
  ok("the seller can extend a deal once", "data" in (await extendDeal("seller", id2, at(t0, 27))) && err(await extendDeal("seller", id2, at(t0, 28))) === "already_extended");
  await settleListing(id2, at(t0, 26 + 30));
  ok("an extended deal survives the original deadline", (await prisma.idListing.findUnique({ where: { id: id2 } }))?.status === "reserved");
  await markHandedOver("seller", id2, at(t0, 30));
  await settleListing(id2, at(t0, 30 + 24 * 3 + 1));
  const auto = await prisma.idListing.findUnique({ where: { id: id2 } });
  ok("a buyer who says nothing for 3 days counts as received: sold, minimum fee $1", auto?.status === "sold" && Number(auto.feeAmount) === 1);

  // ---------- disputes ----------
  const dispute = async (outcome: "for_buyer" | "for_seller") => {
    const id = await newListing(fixedInput({ title: `Disputed ${outcome} ${Math.random()}` }));
    await buyFixed("b3", id, CONTACT);
    await markHandedOver("seller", id);
    return id;
  };
  const d1 = await dispute("for_buyer");
  ok("a dispute needs a real reason", err(await openDispute("b3", d1, "bad")) === "validation_error");
  ok("a stranger can't dispute", err(await openDispute("b4", d1, "I want to complain about this")) === "not_found");
  ok("the buyer disputes", "data" in (await openDispute("b3", d1, "The account was recovered by its old owner")));
  ok("a disputed deal can't be confirmed", err(await confirmReceived("b3", d1)) === "not_allowed");
  ok("an admin decides for the buyer: no sale, no fee", "data" in (await resolveDispute("admin", d1, "for_buyer", "Evidence checked")) && (await prisma.idListing.findUnique({ where: { id: d1 } }))?.status === "cancelled" && (await prisma.invoice.count({ where: { organizerId: org.id, source: "marketplace_fee" } })) === 2);
  const d2 = await dispute("for_seller");
  await openDispute("b3", d2, "I changed my mind about it, sorry");
  ok("an admin decides for the seller: it is sold and the fee is billed", "data" in (await resolveDispute("admin", d2, "for_seller")) && (await prisma.idListing.findUnique({ where: { id: d2 } }))?.status === "sold" && (await prisma.invoice.count({ where: { organizerId: org.id, source: "marketplace_fee" } })) === 3);
  ok("a resolved dispute can't be decided again", err(await resolveDispute("admin", d1, "for_seller")) === "not_disputed");
  ok("one lost dispute doesn't stop the seller", (await sellerEligibility("seller")).ok === true);
  const d3 = await dispute("for_buyer");
  await openDispute("b3", d3, "Account details were wrong from the start");
  await resolveDispute("admin", d3, "for_buyer");
  ok("two lost disputes pause the seller's selling", err(await createListing("seller", fixedInput())) === "seller_blocked");
  await prisma.idListing.updateMany({ where: { disputeOutcome: "for_buyer" }, data: { disputeResolvedAt: new Date(Date.now() - 200 * 24 * HOUR) } });
  ok("the pause ends when the losses are old", (await sellerEligibility("seller")).ok === true);

  // ---------- fees overdue ----------
  const overdue = await prisma.invoice.findFirst({ where: { organizerId: org.id, source: "marketplace_fee" } });
  await prisma.invoice.update({ where: { id: overdue!.id }, data: { dueDate: new Date(Date.now() - 24 * HOUR) } });
  ok("an overdue unpaid fee invoice stops new listings", err(await createListing("seller", fixedInput())) === "fees_overdue");
  await prisma.invoice.updateMany({ where: { organizerId: org.id, source: "marketplace_fee" }, data: { status: "paid", paidAt: new Date() } });
  ok("paying it lifts the stop", (await sellerEligibility("seller")).ok === true);

  // ---------- auctions ----------
  const start = new Date();
  const A = await newListing(aucInput());
  const endsAt = (await prisma.idListing.findUnique({ where: { id: A } }))!.endsAt!;
  ok("an approved auction runs for the time the seller chose", Math.abs(endsAt.getTime() - (start.getTime() + 24 * HOUR)) < 60_000);
  ok("a bid below the starting price is refused", err(await placeBid("b1", A, 4, CONTACT)) === "bid_too_low");
  ok("a bid needs a contact", err(await placeBid("b1", A, 5, "x")) === "contact_required");
  ok("the seller can't bid on their own auction", err(await placeBid("seller", A, 5, CONTACT)) === "own_listing");
  ok("a minor can't bid", err(await placeBid("kid", A, 5, CONTACT)) === "adult_required");
  ok("the first bid may be the starting price", "data" in (await placeBid("b1", A, 5, "+92 300 1111111", at(start, 1))));
  ok("the leader can't bid against themself", err(await placeBid("b1", A, 6, CONTACT, at(start, 1))) === "already_leading");
  ok("a bid must beat the current one by the minimum raise", err(await placeBid("b2", A, 5.25, "+92 300 2222222", at(start, 2))) === "bid_too_low");
  ok("exactly current plus the raise is accepted", "data" in (await placeBid("b2", A, 5.5, "+92 300 2222222", at(start, 2))));
  const pubView = await getListingView(A, "b3", at(start, 3));
  ok("everyone sees the current bid and the least they must bid", pubView!.auction!.currentBid === 5.5 && pubView!.auction!.minNext === 6 && pubView!.auction!.needToAdd === 6);
  const b1View = await getListingView(A, "b1", at(start, 3));
  ok("a bidder sees their own best bid and how much to add to lead again: 5 -> must reach 6, add 1", b1View!.auction!.yourTop === 5 && b1View!.auction!.needToAdd === 1 && b1View!.auction!.youAreLeading === false);
  ok("the leader is told they lead, with nothing to add", (await getListingView(A, "b2", at(start, 3)))!.auction!.youAreLeading === true && (await getListingView(A, "b2", at(start, 3)))!.auction!.needToAdd === 0);
  ok("the public view never contains a bidder's name or contact", !/Name b[0-9]|b[0-9]@x|\+92 300 [12]/.test(JSON.stringify(pubView)));
  ok("the seller sees every bid with the bidder's name, but no contacts yet", await (async () => { const v = await getListingView(A, "seller", at(start, 3)); return v!.seller!.bids.length === 2 && v!.seller!.bids[0].bidder === "Name b2" && v!.seller!.bids.every((b) => b.contact === null); })());
  ok("the previous leader is told they were outbid", (await prisma.notification.count({ where: { userId: "b1", title: "You've been outbid" } })) === 1);
  await placeBid("b3", A, 6.5, "+92 300 3333333", at(start, 4));
  await placeBid("b1", A, 7, "+92 300 1111111", at(start, 5));
  ok("an auction with bids can't be cancelled", err(await cancelListing("seller", A)) === "has_bids");
  const nearEnd = at(endsAt, -2 / 60);
  await placeBid("b2", A, 7.5, "+92 300 2222222", nearEnd);
  const extended = await prisma.idListing.findUnique({ where: { id: A } });
  ok("a bid in the last 5 minutes keeps the auction open 5 more minutes (no sniping)", extended!.endsAt!.getTime() === nearEnd.getTime() + 5 * 60_000 && extended!.extensions === 1);
  const finalEnd = extended!.endsAt!;
  ok("bids after the end are refused", err(await placeBid("b3", A, 8, CONTACT, at(finalEnd, 0.01))) === "auction_closed");

  // the auction ends: the highest bidder is offered the account
  await settleListing(A, at(finalEnd, 0.02));
  const awarded = await prisma.idListing.findUnique({ where: { id: A } });
  ok("the highest bidder (b2, 7.50) is offered the account", awarded?.status === "awarded" && awarded.dealBuyerId === "b2" && Number(awarded.dealAmount) === 7.5);
  const sellerView = await getListingView(A, "seller", at(finalEnd, 0.03));
  ok("the seller can see the offered bidder's contact, and only theirs", sellerView!.seller!.bids.filter((b) => b.contact).length === 1 && sellerView!.seller!.bids.find((b) => b.contact)!.contact === "+92 300 2222222");
  ok("the offered bidder sees there is an offer to answer, without the seller's contact yet", await (async () => { const v = await getListingView(A, "b2", at(finalEnd, 0.03)); return v!.viewer.needsAnswer === true && v!.viewer.sellerContact === null; })());
  ok("nobody else can accept it", err(await acceptOffer("b3", A, at(finalEnd, 0.04))) === "not_allowed");

  // b2 doesn't respond: strike, next bidder (b1 at 7) is offered
  await settleListing(A, at(finalEnd, 25));
  const second = await prisma.idListing.findUnique({ where: { id: A } });
  ok("the winner who doesn't respond in 24h loses the offer and gets a strike", (await prisma.idBuyerStrike.count({ where: { userId: "b2", listingId: A } })) === 1 && (await prisma.idBid.findFirst({ where: { listingId: A, bidderId: "b2", offerState: "expired" } })) !== null);
  ok("the account goes to the next highest bidder, at THEIR OWN top bid (b1, $7)", second?.status === "awarded" && second.dealBuyerId === "b1" && Number(second.dealAmount) === 7);
  ok("the late winner can't accept any more", err(await acceptOffer("b2", A, at(finalEnd, 26))) === "not_allowed");

  // b1 doesn't respond either: next is b3 (6.5)
  await settleListing(A, at(finalEnd, 25 + 25));
  const third = await prisma.idListing.findUnique({ where: { id: A } });
  ok("and then to the third bidder (b3, $6.50)", third?.status === "awarded" && third.dealBuyerId === "b3" && Number(third.dealAmount) === 6.5);
  ok("b3 accepts and gets the seller's contact", await (async () => { const r = await acceptOffer("b3", A, at(finalEnd, 51)); return "data" in r && r.data.sellerContact === CONTACT; })());
  ok("accepting twice is refused", err(await acceptOffer("b3", A, at(finalEnd, 51.5))) !== null);
  ok("hand-over then confirm sells it at b3's bid; the fee is the $1 minimum", "data" in (await markHandedOver("seller", A, at(finalEnd, 52))) && "data" in (await confirmReceived("b3", A, at(finalEnd, 53))) && Number((await prisma.idListing.findUnique({ where: { id: A } }))!.feeAmount) === 1 && (await prisma.idListing.findUnique({ where: { id: A } }))!.status === "sold");

  // nobody responds
  const B = await newListing(aucInput({ title: "Nobody answers" }));
  const bStart = new Date();
  await placeBid("b4", B, 5, "+92 300 4444444", bStart);
  await placeBid("b5", B, 6, "+92 300 5555555", bStart);
  const bEnd = (await prisma.idListing.findUnique({ where: { id: B } }))!.endsAt!;
  await settleListing(B, at(bEnd, 1));
  await settleListing(B, at(bEnd, 26));
  await settleListing(B, at(bEnd, 51));
  ok("if every bidder ignores the offer the auction ends unsold", (await prisma.idListing.findUnique({ where: { id: B } }))?.status === "ended_unsold");
  ok("and both bidders earned a strike", (await prisma.idBuyerStrike.count({ where: { listingId: B } })) === 2);

  // an auction with no bids
  const E = await newListing(aucInput({ title: "No bids" }));
  const eEnd = (await prisma.idListing.findUnique({ where: { id: E } }))!.endsAt!;
  await settleListing(E, at(eEnd, 1));
  ok("an auction with no bids ends unsold", (await prisma.idListing.findUnique({ where: { id: E } }))?.status === "ended_unsold" && !(await listActiveListings()).some((l) => l.id === E));

  // the seller moves on from a bidder
  const S = await newListing(aucInput({ title: "Seller skips" }));
  const sStart = new Date();
  await placeBid("b4", S, 5, "+92 300 4444444", sStart);
  await placeBid("b5", S, 6, "+92 300 5555555", sStart);
  const sEnd = (await prisma.idListing.findUnique({ where: { id: S } }))!.endsAt!;
  await settleListing(S, at(sEnd, 0.5));
  const strikesBefore = await prisma.idBuyerStrike.count({ where: { userId: "b5" } });
  ok("a seller can move on at once; it is no strike if the bidder had under 2 hours", "data" in (await skipBidder("seller", S, at(sEnd, 1))) && (await prisma.idBuyerStrike.count({ where: { userId: "b5" } })) === strikesBefore && (await prisma.idListing.findUnique({ where: { id: S } }))?.dealBuyerId === "b4");
  await skipBidder("seller", S, at(sEnd, 4));
  ok("skipping after 2 hours without an answer is a strike, and with nobody left it ends unsold", (await prisma.idBuyerStrike.count({ where: { userId: "b4" } })) === 2 && (await prisma.idListing.findUnique({ where: { id: S } }))?.status === "ended_unsold");

  // strikes stop a buyer
  await prisma.idBuyerStrike.createMany({ data: [1, 2, 3].map((i) => ({ userId: "badguy", listingId: `x${i}`, reason: "no_response" })) });
  const C = await newListing(aucInput({ title: "Strike test" }));
  ok("three strikes stop a buyer from bidding", err(await placeBid("badguy", C, 5, CONTACT)) === "buyer_blocked" && err(await buyFixed("badguy", await newListing(fixedInput({ title: "Strike test fixed" })), CONTACT)) === "buyer_blocked");

  // cancelling, the sweep job, review switch
  ok("a seller can cancel an auction that has no bids", "data" in (await cancelListing("seller", C)));
  const J = await newListing(aucInput({ title: "Job sweep" }));
  await placeBid("b6", J, 5, "+92 300 6666666", new Date());
  const jEnd = (await prisma.idListing.findUnique({ where: { id: J } }))!.endsAt!;
  const swept = await runIdMarketJobs(at(jEnd, 1));
  ok("the sweep job settles ended auctions without anyone opening them", swept.settled >= 1 && (await prisma.idListing.findUnique({ where: { id: J } }))?.status === "awarded");
  await updateMarketSettings({ needsReview: false });
  const live = await createListing("seller", fixedInput({ title: "Goes live at once" }));
  ok("with review switched off a listing goes live immediately", "data" in live && live.data.status === "active");
  await updateMarketSettings({ enabled: false });
  ok("switching the marketplace off stops new bids and purchases", err(await buyFixed("b1", (live as { data: { id: string } }).data.id, CONTACT)) === "market_off");

  console.log(fails === 0 ? "\nAll checks passed." : `\n${fails} check(s) failed.`);
  await prisma.$disconnect();
  process.exit(fails === 0 ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
