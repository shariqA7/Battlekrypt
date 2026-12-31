// The organizer's result-screenshot scans on the plans page: what the plan gives and how much is used, scans bought
// in packs, the total left, and how to get more (upgrade the plan above, or buy a pack here). The out-of-scans
// popup links here (#scans).
import { prisma } from "@/lib/prisma";
import { balanceLine } from "@/lib/result-import-client";
import { getImportBalance } from "@/lib/services/import-quota";
import { getPackOffer, listMyScanPackRequests } from "@/lib/services/scan-packs";
import { formatMoney } from "@/lib/money";
import ScanPackForm from "./ScanPackForm";

const dateFmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default async function ImportScansSection({ userId, paymentInstructions }: { userId: string; paymentInstructions: string | null }) {
  const org = await prisma.organizerProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!org) return null;
  const [b, offer, requests] = await Promise.all([getImportBalance(org.id), getPackOffer(), listMyScanPackRequests(org.id)]);
  const pending = requests.find((r) => r.status === "pending");
  const lastRejected = requests[0]?.status === "rejected" ? requests[0] : null;

  return (
    <div id="scans" className="bg-bk-surface border border-bk-border p-4 mb-3 scroll-mt-24">
      <p className="font-sans text-[11px] tracking-[0.8px] uppercase text-bk-muted mb-1">Result screenshot scans</p>
      <p className="font-sans text-[13px] text-bk-heading">
        {b.planLimit > 0 ? (
          <>
            Your plan: <span className="font-mono">{b.planUsed.toLocaleString("en-US")}</span> of <span className="font-mono">{b.planLimit.toLocaleString("en-US")}</span> used this month
            <span className="text-bk-muted"> · comes back {dateFmt(b.resetsAt)}</span>
          </>
        ) : (
          <>Your plan doesn&apos;t include screenshot scans. Upgrade your plan below, or buy a pack.</>
        )}
      </p>
      <p className="font-sans text-[13px] text-bk-heading mt-1">
        Bought scans: <span className="font-mono">{b.packLeft.toLocaleString("en-US")}</span>
        <span className="text-bk-muted"> · they don&apos;t expire</span>
      </p>
      <p className="font-sans text-[13px] text-bk-gold-light mt-1">{balanceLine(b)}</p>
      <p className="font-sans text-[11px] text-bk-muted mt-1">One scan = one screenshot read. Matches usually take about 8 screenshots. A screenshot we couldn&apos;t read is not counted.</p>

      {!offer.importEnabled && <p className="font-sans text-[12px] text-bk-amber mt-3">Screenshot import is switched off for now.</p>}
      {pending && (
        <p className="font-sans text-[12px] text-amber-400 mt-3">
          Your request for {pending.scans.toLocaleString("en-US")} scans ({formatMoney(pending.priceAmount, pending.priceCurrency)}) is waiting for admin review.
        </p>
      )}
      {lastRejected && (
        <p className="font-sans text-[12px] text-bk-live mt-3">Your last scan request was declined{lastRejected.adminNote ? `: ${lastRejected.adminNote}` : "."}</p>
      )}
      {offer.importEnabled && !pending && (
        offer.forSale ? (
          <div className="mt-3">
            <p className="font-sans text-[12px] text-bk-body mb-2">
              Need more? A pack adds {offer.size.toLocaleString("en-US")} scans for{" "}
              <span className="font-mono text-bk-heading">{formatMoney(offer.priceAmount!, offer.priceCurrency!)}</span>.
            </p>
            <ScanPackForm packSize={offer.size} unitPrice={offer.priceAmount!} currency={offer.priceCurrency!} paymentInstructions={paymentInstructions} />
          </div>
        ) : (
          <p className="font-sans text-[12px] text-bk-muted mt-3">Scan packs aren&apos;t for sale yet. To get more scans, upgrade your plan.</p>
        )
      )}
    </div>
  );
}
