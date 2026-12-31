"use client";

// Buy scans for the result-screenshot import: pick how many packs, pay outside the app, upload the proof and the
// transaction ID. An admin approves and the scans are added (same flow as buying a plan).
import { useState } from "react";
import { useRouter } from "next/navigation";
import FileUpload from "@/components/ui/FileUpload";
import { formatMoney } from "@/lib/money";
import { MAX_PACKS_PER_REQUEST, packTotals } from "@/lib/scan-pack-rules";

export default function ScanPackForm({ packSize, unitPrice, currency, paymentInstructions }: {
  packSize: number; unitPrice: number; currency: string; paymentInstructions: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [packs, setPacks] = useState(1);
  const [proofUrl, setProofUrl] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const t = packTotals(packs, packSize, unitPrice);

  async function submit() {
    if (!proofUrl) { setError("Please upload your payment screenshot first."); return; }
    setSubmitting(true);
    setError(null);
    const res = await fetch("/api/organizer/scan-packs", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ packs, proofUrl, reference }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      setError(body?.error?.message ?? "Something went wrong.");
      setSubmitting(false);
      return;
    }
    router.refresh();
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="bg-bk-primary text-bk-on-primary font-sans font-bold text-[11px] tracking-[0.8px] uppercase px-4 py-2">
        Buy scans
      </button>
    );
  }
  return (
    <div className="mt-3 border-t border-bk-border pt-3">
      <label className="block font-sans text-[11px] tracking-[0.8px] uppercase text-bk-muted mb-1" htmlFor="scan-packs">Packs of {packSize.toLocaleString("en-US")} scans</label>
      <select id="scan-packs" value={packs} onChange={(e) => setPacks(Number(e.target.value))} className="bg-bk-bg border border-bk-border text-bk-heading text-[13px] px-3 h-[36px]">
        {Array.from({ length: MAX_PACKS_PER_REQUEST }, (_, i) => i + 1).slice(0, 10).map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <div className="bg-bk-bg border border-bk-border px-3 py-2.5 my-3 font-sans text-[13px] text-bk-heading">
        <p className="flex justify-between"><span>Scans you get</span><span className="font-mono">{t.scans.toLocaleString("en-US")}</span></p>
        <p className="flex justify-between font-bold border-t border-bk-border mt-1 pt-1"><span>Send exactly</span><span className="font-mono">{formatMoney(t.total, currency)}</span></p>
        <p className="text-[11px] text-bk-muted mt-1">Bought scans don&apos;t expire. They are used after your plan&apos;s monthly scans.</p>
      </div>
      {paymentInstructions ? (
        <div className="bg-bk-bg border border-bk-gold-light/40 px-3 py-2.5 mb-3">
          <p className="font-sans text-[11px] tracking-[0.8px] uppercase text-bk-gold-light mb-1">How to pay</p>
          <p className="font-sans text-[13px] text-bk-heading whitespace-pre-wrap">{paymentInstructions}</p>
        </div>
      ) : (
        <p className="font-sans text-[12px] text-bk-muted mb-3">Payment instructions haven&apos;t been set yet. Please contact support before paying.</p>
      )}
      <div className="mb-3">
        <FileUpload bucket="payment-proofs" isPrivate ownerFolder pathPrefix="scan-proofs" label="Upload payment screenshot" onUploaded={setProofUrl} />
        <input
          type="text" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} autoComplete="off"
          placeholder="Transaction ID from your receipt" aria-label="Transaction ID"
          className="mt-2 w-full bg-bk-bg border border-bk-border text-bk-heading text-[13px] px-3 h-[36px]"
        />
      </div>
      {error && <p className="text-bk-live text-[12px] font-sans mb-2" role="alert">{error}</p>}
      <div className="flex items-center gap-3">
        <button type="button" onClick={submit} disabled={submitting} className="bg-bk-primary text-bk-on-primary font-sans font-bold text-[11px] tracking-[0.8px] uppercase px-4 py-2 disabled:opacity-50">
          {submitting ? "Submitting..." : "Submit for approval"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="font-sans text-[12px] text-bk-muted underline">Cancel</button>
      </div>
    </div>
  );
}
