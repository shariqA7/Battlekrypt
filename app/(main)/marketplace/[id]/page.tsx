"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { formatMoney } from "@/lib/money";
import type { getListingView } from "@/lib/services/id-market";
import { STATUS, ghost, input, label, panel, primary, when } from "@/components/marketplace/ui";

type View = NonNullable<Awaited<ReturnType<typeof getListingView>>>;

export default function Listing() {
  const { id } = useParams<{ id: string }>();
  const [v, setV] = useState<View | null>(null);
  const [missing, setMissing] = useState(false);
  const [contact, setContact] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const api = `/api/marketplace/listings/${id}`;

  const load = useCallback(async () => {
    const r = await fetch(api, { cache: "no-store" });
    if (r.ok) setV(await r.json());
    else if (r.status === 404) setMissing(true);
  }, [api]);
  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(load, 15000); // bids and deadlines move without a reload
    return () => { clearTimeout(first); clearInterval(t); };
  }, [load]);

  async function send(path: string, body?: object, method = "POST") {
    setBusy(true); setError("");
    try {
      const r = await fetch(api + path, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
      if (!r.ok) {
        const j = await r.json().catch(() => null);
        setError(r.status === 401 ? "Sign in to do this." : j?.error?.message ?? "That didn’t work. Try again.");
      } else setAmount("");
      await load();
    } catch { setError("No connection. Try again."); }
    setBusy(false);
  }
  const deal = (action: string, extra?: object) => send("/deal", { action, ...extra });

  if (missing) return <main className="p-8 text-bk-body">This listing isn’t available.</main>;
  if (!v) return <main className="p-8 text-bk-muted">Loading…</main>;
  const { auction: a, viewer: me, seller } = v;
  const money = (n: number) => formatMoney(n, v.currency);
  const inDeal = v.status === "reserved" || v.status === "awarded";
  const accepted = inDeal && (seller ? !!seller.deal?.accepted : !me.needsAnswer);
  const contactBox = (
    <>
      <label className={label} htmlFor="contact">Your contact (WhatsApp number, for example)</label>
      <input id="contact" className={input} value={contact} maxLength={120} onChange={(e) => setContact(e.target.value)} />
    </>
  );

  return (
    <main className="max-w-5xl mx-auto px-4 py-8 font-sans text-bk-body grid gap-6 md:grid-cols-[1fr_340px]">
      <section>
        <h1 className="text-2xl font-bold text-bk-heading">{v.title}</h1>
        <p className="text-[13px] text-bk-muted">{v.game?.name}, {v.offer ? `offered by ${v.sellerName} to ${v.offer.organization}` : `sold by ${v.sellerName}`}</p>
        <div className="grid gap-2 my-4">
          {v.media.map((m) => m.kind === "video"
            ? <video key={m.url} src={m.url} controls preload="metadata" className="w-full" />
            // eslint-disable-next-line @next/next/no-img-element
            : <img key={m.url} src={m.url} alt={v.title} loading="lazy" className="w-full" />)}
        </div>
        <p className="whitespace-pre-wrap text-[14px]">{v.description}</p>
      </section>

      <aside className="space-y-3">
        <div className={panel}>
          <p className="text-[12px] text-bk-muted">{STATUS[v.status] ?? v.status}</p>
          {a ? (
            <>
              <p className="font-mono text-2xl text-bk-heading">{money(a.currentBid ?? a.startPrice)}</p>
              <p className="text-[12px] text-bk-muted">{a.currentBid == null ? "Starting price" : `Current bid, ${a.bidCount} so far`}. Ends {when(a.endsAt)}</p>
              {a.yourTop != null && (
                <p className="text-[13px] mt-2">
                  Your best bid is {money(a.yourTop)}. {a.youAreLeading ? "You’re leading." : `Add ${money(a.needToAdd)} or more to lead.`}
                </p>
              )}
              {a.open && !a.youAreLeading && (
                <>
                  <label className={label} htmlFor="bid">Your bid ({money(a.minNext)} or more)</label>
                  <input id="bid" type="number" step="0.01" min={a.minNext} className={input} value={amount} onChange={(e) => setAmount(e.target.value)} />
                  {contactBox}
                  <button className={`${primary} mt-3`} disabled={busy || !amount || contact.trim().length < 5} onClick={() => send("/bid", { amount, contact })}>Place bid</button>
                </>
              )}
            </>
          ) : (
            <>
              <p className="font-mono text-2xl text-bk-heading">{money(v.fixedPrice!)}</p>
              {v.status === "active" && !me.isSeller && (
                <>
                  {contactBox}
                  <button className={`${primary} mt-3`} disabled={busy || contact.trim().length < 5}
                    onClick={() => confirm("Reserve this account? The seller will get your contact.") && send("/buy", { contact })}>Buy now</button>
                </>
              )}
            </>
          )}
        </div>

        {v.offer && v.status === "negotiating" && (
          <div className={panel}>
            {v.offer.counter != null && <p>Counter-offer: <b className="font-mono">{money(v.offer.counter)}</b></p>}
            {v.offer.isBuyer ? (
              <>
                <p className="text-[12px] text-bk-muted">If you buy, you pay a {v.offer.feePercent}% platform fee (minimum {v.offer.feeMin} USD).</p>
                {contactBox}
                <label className={label} htmlFor="counter">Counter-offer (optional)</label>
                <input id="counter" type="number" step="0.01" min="0.01" className={input} value={amount} onChange={(e) => setAmount(e.target.value)} />
                <div className="flex flex-wrap gap-2 mt-3">
                  <button className={primary} disabled={busy || contact.trim().length < 5} onClick={() => confirm(`Buy at ${money(v.offer!.asking)}?`) && send("/offer", { action: "accept", contact })}>Accept {money(v.offer.asking)}</button>
                  <button className={ghost} disabled={busy || !amount || contact.trim().length < 5} onClick={() => send("/offer", { action: "counter", amount, contact })}>Send counter-offer</button>
                  <button className={ghost} disabled={busy} onClick={() => confirm("Turn this offer down?") && send("/offer", { action: "reject" })}>Reject</button>
                </div>
              </>
            ) : v.offer.counter != null ? (
              <button className={`${primary} mt-3`} disabled={busy} onClick={() => confirm(`Sell at ${money(v.offer!.counter!)}?`) && send("/offer", { action: "accept", amount: v.offer!.counter })}>Accept counter-offer</button>
            ) : <p className="text-[13px]">Waiting for {v.offer.organization} to answer.</p>}
          </div>
        )}

        {me.isDealBuyer && inDeal && (
          <div className={panel}>
            {me.needsAnswer ? (
              <>
                <p>This account is offered to you. Answer by {when(me.dealExpiresAt)}, or you get a strike and the next bidder is offered it.</p>
                <button className={`${primary} mt-3`} disabled={busy} onClick={() => deal("accept")}>Accept and get the seller’s contact</button>
              </>
            ) : (
              <>
                <p>Seller’s contact: <b className="font-mono text-bk-heading select-all">{me.sellerContact}</b></p>
                <p className="text-[13px] mt-1">{me.handedOverAt
                  ? `The seller says it’s handed over. Check it and confirm. If you do nothing, it counts as received on ${when(me.confirmDueAt)}.`
                  : `The seller has until ${when(me.dealExpiresAt)} to hand it over.`}</p>
                {me.handedOverAt && <button className={`${primary} mt-3`} disabled={busy} onClick={() => confirm("Confirm you received the account? This completes the sale.") && deal("confirm")}>I received the account</button>}
                <label className={label} htmlFor="why">Something wrong? Describe it (10 characters or more)</label>
                <textarea id="why" className={input} rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
                <button className={`${ghost} mt-2`} disabled={busy || reason.trim().length < 10} onClick={() => deal("dispute", { reason })}>Report a problem</button>
              </>
            )}
          </div>
        )}

        {seller && (
          <div className={panel}>
            {seller.reviewNote && <p className="mb-2">Review note: {seller.reviewNote}</p>}
            {!v.offer && <p className="text-[12px] text-bk-muted">Fee: {seller.feePercent}%{seller.fee ? `, currently ${money(seller.fee)}` : ""}</p>}
            {inDeal && seller.deal && (
              <>
                <p className="mt-2">{accepted ? "Buyer accepted" : "Waiting for the bidder"} at {money(seller.deal.amount!)}. Contact: <b className="font-mono select-all">{seller.deal.buyerContact}</b></p>
                {me.dealExpiresAt && !me.handedOverAt && <p className="text-[12px] text-bk-muted">Deadline {when(me.dealExpiresAt)}</p>}
                <div className="flex flex-wrap gap-2 mt-3">
                  {!accepted && <button className={ghost} disabled={busy} onClick={() => confirm("Move on to the next bidder? You can’t go back.") && deal("skip")}>Skip this bidder</button>}
                  {accepted && !me.handedOverAt && (
                    <>
                      <button className={primary} disabled={busy} onClick={() => confirm("Have you handed the account over?") && deal("handover")}>Mark handed over</button>
                      <button className={ghost} disabled={busy} onClick={() => deal("extend")}>Add 24 hours</button>
                    </>
                  )}
                </div>
                {me.handedOverAt && <p className="text-[13px] mt-2">Waiting for the buyer to confirm, until {when(me.confirmDueAt)}.</p>}
              </>
            )}
            {seller.bids.length > 0 && (
              <ul className="mt-3 text-[13px] space-y-1">
                {seller.bids.map((b, i) => <li key={i} className="flex justify-between gap-2"><span>{b.bidder}</span><span className="font-mono">{money(b.amount)}</span></li>)}
              </ul>
            )}
            {["active", "pending_review", "negotiating"].includes(v.status) && !(a && a.bidCount > 0) && (
              <button className={`${ghost} mt-3`} disabled={busy} onClick={() => confirm("Cancel this listing?") && send("", undefined, "DELETE")}>Cancel listing</button>
            )}
          </div>
        )}
        {v.status === "disputed" && <p className={panel}>An admin is reviewing a reported problem.</p>}
        {error && <p role="alert" className="text-bk-live text-[13px]">{error} {error.includes("date of birth") && <Link href="/dashboard/profile" className="underline">Open profile</Link>}</p>}
      </aside>
    </main>
  );
}
