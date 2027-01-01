"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import FileUpload from "@/components/ui/FileUpload";
import { input, label, primary } from "@/components/marketplace/ui";

type Media = { kind: "image" | "video"; url: string };

export default function SellForm({ games, currencies, organizations }: { games: { id: string; name: string }[]; currencies: string[]; organizations?: { id: string; name: string }[] }) {
  const router = useRouter();
  const [f, setF] = useState({ gameId: "", title: "", description: "", saleType: "fixed", currency: currencies[0] ?? "USD", fixedPrice: "", startPrice: "", minIncrement: "", durationHours: "24", sellerContact: "", organizerId: "" });
  const [media, setMedia] = useState<Media[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const images = media.filter((m) => m.kind === "image").length;
  const hasVideo = media.some((m) => m.kind === "video");

  const field = (k: keyof typeof f, text: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className={label}>{text}
      <input className={`${input} mt-1`} required value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...props} />
    </label>
  );
  const select = (k: keyof typeof f, text: string, options: [string, string][]) => (
    <label className={label}>{text}
      <select className={`${input} mt-1`} required value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!media.length) return setError("Add at least one picture or video.");
    setBusy(true); setError("");
    try {
      const r = await fetch(organizations ? "/api/marketplace/offers" : "/api/marketplace/listings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, media }) });
      const j = await r.json();
      if (r.ok) return router.push(`/marketplace/${j.id}`);
      setError(j.error?.message ?? "The listing wasn’t saved.");
    } catch { setError("The listing wasn’t saved. Try again."); }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="max-w-xl mx-auto px-4 py-8 font-sans text-bk-body">
      <h1 className="text-2xl font-bold text-bk-heading">{organizations ? "Sell to an organization" : "Sell an account"}</h1>
      {organizations && select("organizerId", "Organization", [["", "Choose an organization"], ...organizations.map((o): [string, string] => [o.id, o.name])])}
      {select("gameId", "Game", [["", "Choose a game"], ...games.map((g): [string, string] => [g.id, g.name])])}
      {field("title", "Title", { minLength: 3, maxLength: 100 })}
      <label className={label}>Description (rank, level, items, region)
        <textarea className={`${input} mt-1`} rows={5} required minLength={10} maxLength={4000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </label>

      <p className={label}>Pictures ({images} of 10) and one video (up to 3 minutes and 50 MB)</p>
      <ul className="flex flex-wrap gap-2 mb-2">
        {media.map((m, i) => (
          <li key={m.url}><button type="button" className="border border-bk-border text-[12px] px-2 py-1" onClick={() => setMedia(media.filter((x) => x.url !== m.url))}>{m.kind === "video" ? "Video" : `Picture ${i + 1}`} (remove)</button></li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-2">
        {images < 10 && <FileUpload key={`i${media.length}`} bucket="tournament-assets" pathPrefix="id-market" label="Add picture" onUploaded={(url) => setMedia((m) => [...m, { kind: "image", url }])} />}
        {!hasVideo && <FileUpload bucket="tournament-assets" pathPrefix="id-market" accept="video/mp4,video/webm" maxVideoSeconds={180} label="Add video" onUploaded={(url) => setMedia((m) => [...m, { kind: "video", url }])} />}
      </div>

      {!organizations && select("saleType", "How to sell", [["fixed", "Fixed price"], ["auction", "Auction"]])}
      {select("currency", "Currency", currencies.map((c): [string, string] => [c, c]))}
      {f.saleType === "fixed" ? field("fixedPrice", organizations ? "Asking price" : "Price", { type: "number", min: "0.01", step: "0.01" }) : (
        <>
          {field("startPrice", "Starting price", { type: "number", min: "0.01", step: "0.01" })}
          {field("minIncrement", "Minimum raise per bid", { type: "number", min: "0.01", step: "0.01" })}
          {field("durationHours", "Duration in hours (1 to 336)", { type: "number", min: 1, max: 336, step: 0.25 })}
        </>
      )}
      {field("sellerContact", "Your contact (shared once a price is agreed)", { minLength: 5, maxLength: 120 })}
      {error && <p role="alert" className="text-bk-live text-[13px] mt-3">{error}</p>}
      <button className={`${primary} mt-5`} disabled={busy}>{busy ? "Submitting…" : organizations ? "Send offer" : "Submit listing"}</button>
    </form>
  );
}
