import { requireStaffPage } from "@/lib/admin-page";
import { hasAccess } from "@/lib/staff-permissions";
import { listForAdmin } from "@/lib/services/id-market";
import { formatMoney } from "@/lib/money";
import Decide from "./Decide";
import { panel, when } from "@/components/marketplace/ui";

export const dynamic = "force-dynamic";

export default async function MarketQueue() {
  const staff = await requireStaffPage("approvals");
  const { pending, disputed } = await listForAdmin();
  const canEdit = hasAccess(staff, "approvals", "edit");
  const card = (l: (typeof pending)[number], dispute: boolean) => (
    <li key={l.id} className={`${panel} space-y-2`}>
      <p className="font-bold text-bk-heading">{l.title}, {formatMoney(Number(dispute ? l.dealAmount : l.fixedPrice ?? l.startPrice), l.currency)}</p>
      <p className="text-[13px] whitespace-pre-wrap">{l.description}</p>
      <p className="text-[13px]">{l.media.map((m, i) => <a key={m.url} href={m.url} target="_blank" rel="noreferrer" className="underline mr-3">{m.kind} {i + 1}</a>)}</p>
      {dispute && (
        <p className="text-[13px]">Problem reported {when(l.disputeOpenedAt)}: {l.disputeReason}<br />
          Buyer contact: {l.dealBuyerContact}. Seller contact: {l.sellerContact}. {l.handedOverAt ? `Seller marked it handed over ${when(l.handedOverAt)}.` : "Not marked handed over."}</p>
      )}
      {canEdit && <Decide id={l.id} dispute={dispute} />}
    </li>
  );
  return (
    <div className="text-bk-body">
      <h2 className="font-bold text-bk-heading mb-2">Listings waiting for review</h2>
      {pending.length ? <ul className="space-y-3">{pending.map((l) => card(l, false))}</ul> : <p>Nothing to review.</p>}
      <h2 className="font-bold text-bk-heading mt-6 mb-2">Disputes</h2>
      {disputed.length ? <ul className="space-y-3">{disputed.map((l) => card(l, true))}</ul> : <p>No open disputes.</p>}
    </div>
  );
}
