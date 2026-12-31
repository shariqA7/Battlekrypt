import { requireAdminPage } from "@/lib/admin-page";
import { SectionHeading } from "@/components/ui/Panel";
import { getImportCostSummary, getPackOffer, listPendingScanPacks } from "@/lib/services/scan-packs";
import ImportAdminManager from "./ImportAdminManager";

export default async function AdminImportPage() {
  await requireAdminPage("payments");
  const [offer, pending, cost] = await Promise.all([getPackOffer(), listPendingScanPacks(), getImportCostSummary(30)]);
  return (
    <div className="space-y-6">
      <div>
        <SectionHeading>Screenshot import</SectionHeading>
        <p className="font-sans text-[13px] text-bk-body pl-[19px]">
          Organizers read match results from screenshots. Plans give a monthly number of scans (set per plan under Plans); packs
          add more. Here: the on/off switch and the pack offer, pack payments to approve, and what the reads really cost.
        </p>
      </div>
      <ImportAdminManager
        offer={offer}
        pending={pending.map((p) => ({ ...p, createdAt: p.createdAt.toISOString() }))}
        cost={cost}
      />
    </div>
  );
}
