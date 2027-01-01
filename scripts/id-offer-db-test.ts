// A player selling an account to one organization: privacy, counter-offer, hand-over and who pays the fee.
import { prisma } from "../lib/prisma";
import { answerOffer, confirmReceived, createOffer, getListingView, listActiveListings, markHandedOver, updateMarketSettings } from "../lib/services/id-market";

const ok = (name: string, cond: boolean) => console.log(`${cond ? "PASS" : "FAIL"} ${name}`);
const err = (r: object) => ("error" in r ? (r as { error: string }).error : null);
const base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://cdn.test";

async function main() {
  await prisma.user.createMany({ data: ["p", "o", "x"].map((u) => ({ id: u, email: `${u}@x.com`, displayName: u })) });
  await prisma.playerProfile.create({ data: { userId: "p", firstName: "p", lastName: "x", birthDate: new Date("1995-01-01") } });
  await prisma.plan.upsert({ where: { code: "organizer_mkt_test" }, update: {}, create: { code: "organizer_mkt_test", audience: "organizer", name: "T", isPaid: true, limits: {} } });
  const org = await prisma.organizerProfile.create({ data: { userId: "o", orgName: "Org", planCode: "organizer_mkt_test" } });
  await prisma.identityVerification.create({ data: { organizerId: org.id, status: "approved", docType: "nic", over18Confirmed: true, validUntil: new Date(Date.now() + 3e10) } });
  const game = await prisma.game.create({ data: { name: "G", isApproved: true, allowIdSales: true } });
  await updateMarketSettings({ enabled: true, feePercent: 5, feeMin: 1 });
  const made = await createOffer("p", { organizerId: org.id, gameId: game.id, title: "My account", description: "Level 70, rare skins", currency: "USD", fixedPrice: 100, sellerContact: "+92 300 1111111", media: [{ kind: "image", url: `${base}/storage/v1/object/public/listing-media/a.png` }] });
  if (!("data" in made)) throw new Error(made.message);
  const id = made.data.id;
  ok("an offer is private and never listed", (await getListingView(id, "x")) === null && (await getListingView(id, null)) === null && (await listActiveListings()).length === 0);
  ok("a stranger can't answer it", err(await answerOffer("x", id, { action: "accept", contact: "+92 300 2222222" })) === "not_found");
  ok("the player can't accept their own asking price", err(await answerOffer("p", id, { action: "accept", amount: 100 })) === "not_allowed");
  ok("the organization counters", "data" in (await answerOffer("o", id, { action: "counter", amount: 80, contact: "+92 300 2222222" })));
  ok("no contact is shared before agreement", (await getListingView(id, "p"))?.seller?.deal === null && (await getListingView(id, "o"))?.viewer.sellerContact === null);
  ok("a stale price can't be accepted", err(await answerOffer("p", id, { action: "accept", amount: 90 })) === "changed");
  ok("the player accepts the counter", "data" in (await answerOffer("p", id, { action: "accept", amount: 80 })));
  ok("contacts are shared after agreement", (await getListingView(id, "o"))?.viewer.sellerContact === "+92 300 1111111" && (await getListingView(id, "p"))?.seller?.deal?.buyerContact === "+92 300 2222222");
  ok("hand-over and confirmation complete the sale", "data" in (await markHandedOver("p", id)) && "data" in (await confirmReceived("o", id)));
  const done = await prisma.idListing.findUniqueOrThrow({ where: { id } });
  const invoice = done.feeInvoiceId ? await prisma.invoice.findUnique({ where: { id: done.feeInvoiceId } }) : null;
  ok("the organization is invoiced 5% of the agreed price", Number(done.feeAmount) === 4 && invoice?.organizerId === org.id);
}
main().then(() => prisma.$disconnect());
