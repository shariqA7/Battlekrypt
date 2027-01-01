import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { listMyBids, listMyListings, listMyPurchases, listOffersToMe } from "@/lib/services/id-market";
import { formatMoney } from "@/lib/money";
import { STATUS, panel } from "@/components/marketplace/ui";

export default async function Mine() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirectTo=/marketplace/mine");
  const [listings, bids, buys, offers] = await Promise.all([listMyListings(user.id), listMyBids(user.id), listMyPurchases(user.id), listOffersToMe(user.id)]);
  const row = (id: string, title: string, detail: string, extra?: React.ReactNode) => (
    <li key={id} className={panel}>
      <Link href={`/marketplace/${id}`} className="font-bold text-bk-heading underline">{title}</Link>
      <p className="text-[13px] text-bk-muted">{detail}</p>{extra}
    </li>
  );
  return (
    <main className="max-w-3xl mx-auto px-4 py-8 font-sans text-bk-body">
      <h1 className="text-2xl font-bold text-bk-heading">My sales and bids</h1>
      <h2 className="font-bold text-bk-heading mt-6 mb-2">Selling</h2>
      {listings.length === 0 ? <p>No listings yet. <Link href="/marketplace/sell" className="underline">Sell an account</Link></p> : (
        <ul className="space-y-2">
          {listings.map((l) => {
            const price = l.fixedPrice ?? l.currentBid;
            return row(l.id, l.title, `${STATUS[l.status] ?? l.status}${price ? `, ${formatMoney(Number(price), l.currency)}` : ""}`,
              l.feeInvoiceId ? <Link href={`/invoices/${l.feeInvoiceId}`} className="text-[13px] underline">Fee invoice</Link> : null);
          })}
        </ul>
      )}
      <h2 className="font-bold text-bk-heading mt-6 mb-2">Buying</h2>
      {offers.length > 0 && (
        <ul className="space-y-2 mb-4">
          {offers.map((o) => row(o.id, o.title, `Offered to you by a player, asking ${formatMoney(Number(o.fixedPrice), o.currency)}`))}
        </ul>
      )}
      {buys.length > 0 && (
        <ul className="space-y-2 mb-4">
          {buys.map((p) => row(p.id, p.title, `${STATUS[p.status] ?? p.status}, ${formatMoney(Number(p.dealAmount), p.currency)}`))}
        </ul>
      )}
      {bids.length === 0 ? <p>No auction bids yet. <Link href="/marketplace?type=auction" className="underline">See auctions</Link></p> : (
        <ul className="space-y-2">
          {bids.map((b) => row(b.listingId, b.title,
            `${b.offeredToYou ? "Offered to you: answer now" : STATUS[b.status] ?? b.status}. Your bid ${formatMoney(b.yourBid!, b.currency)}${b.status === "active" ? (b.youAreLeading ? ", leading" : ", outbid") : ""}`))}
        </ul>
      )}
    </main>
  );
}
