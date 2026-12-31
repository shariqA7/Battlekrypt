import { requireStaffPage } from "@/lib/admin-page";
import { hasAccess } from "@/lib/staff-permissions";
import { getMarketSettings } from "@/lib/services/id-market";
import MarketSettingsForm from "./MarketSettingsForm";

export const dynamic = "force-dynamic";

export default async function Page() {
  const staff = await requireStaffPage("settings");
  const s = await getMarketSettings();
  return <MarketSettingsForm canEdit={hasAccess(staff, "settings", "edit")}
    initial={{ enabled: s.enabled, needsReview: s.needsReview, feePercent: String(s.feePercent), feeMin: String(s.feeMin) }} />;
}
