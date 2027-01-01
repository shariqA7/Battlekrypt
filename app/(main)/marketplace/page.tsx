import Link from "next/link";
import { getMarketSettings, listActiveListings } from "@/lib/services/id-market";
import { formatMoney } from "@/lib/money";
import { prisma } from "@/lib/prisma";
import { ghost, input, primary } from "@/components/marketplace/ui";

export const dynamic = "force-dynamic";

export default async function Marketplace({ searchParams }: { searchParams: Promise<{ type?: string; game?: string }> }) {
  const { type, game } = await searchParams;
  const saleType = type === "fixed" || type === "auction" ? type : undefined;
  const { enabled } = await getMarketSettings();
  const rows = enabled ? await listActiveListings({ saleType, gameId: game || undefined }) : [];
  const games = enabled ? await prisma.game.findMany({ where: { isApproved: true, allowIdSales: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];
  return (
    <main className="max-w-5xl mx-auto px-4 py-8 font-sans text-bk-body">
      <h1 className="text-2xl font-bold text-bk-heading">Game ID marketplace</h1>
      <p className="text-[13px] text-bk-muted mt-1">You pay the seller directly. BattleKrypt never holds your money.</p>
      <nav className="flex flex-wrap gap-2 my-4">
        {[["", "All"], ["fixed", "Fixed price"], ["auction", "Auctions"]].map(([v, t]) => (
          <Link key={t} href={`/marketplace?${new URLSearchParams({ ...(v && { type: v }), ...(game && { game }) })}`} className={(saleType ?? "") === v ? primary : ghost}>{t}</Link>
        ))}
        <Link href="/marketplace/sell" className={`${ghost} sm:ml-auto`}>Sell an account</Link>
        <Link href="/marketplace/offer" className={ghost}>Sell to an organization</Link>
        <Link href="/marketplace/mine" className={ghost}>My sales and bids</Link>
      </nav>
      {games.length > 1 && (
        <form className="flex gap-2 mb-4">
          {saleType && <input type="hidden" name="type" value={saleType} />}
          <select name="game" aria-label="Game" defaultValue={game ?? ""} className={`${input} max-w-xs`}>
            <option value="">All games</option>
            {games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <button className={ghost}>Show</button>
        </form>
      )}
      {!enabled ? <p>The marketplace isn’t open yet.</p> : rows.length === 0 ? <p>Nothing is for sale here right now.</p> : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((r) => (
            <li key={r.id} className="border border-bk-border bg-bk-surface">
              <Link href={`/marketplace/${r.id}`} className="block">
                {r.cover?.kind === "image"
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={r.cover.url} alt="" className="w-full aspect-video object-cover" />
                  : <div className="w-full aspect-video grid place-items-center text-bk-muted text-[12px]">Video</div>}
                <div className="p-3">
                  <p className="font-bold text-bk-heading">{r.title}</p>
                  <p className="text-[12px] text-bk-muted">{r.gameName}</p>
                  <p className="font-mono text-bk-heading mt-2">{formatMoney(r.price!, r.currency)}</p>
                  <p className="text-[12px] text-bk-muted">
                    {r.saleType === "fixed" ? "Fixed price" : `${r.bidCount} bids, ends ${r.endsAt?.toISOString().slice(0, 16).replace("T", " ")} UTC`}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
