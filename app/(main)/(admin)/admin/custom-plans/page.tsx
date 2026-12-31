import { pick } from "@/lib/pick";
import FilterBar from "@/components/ui/FilterBar";
import { requireAdminPage } from "@/lib/admin-page";
import { listCustomRequestsForAdmin } from "@/lib/services/custom-plans";
import { listPlans } from "@/lib/services/plan-requests";
import { getEnabledCurrencies } from "@/lib/services/currencies";
import { SectionHeading } from "@/components/ui/Panel";
import CustomPlansManager from "./CustomPlansManager";

export default async function AdminCustomPlansPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireAdminPage("plans");
  const status = pick((await searchParams).status, ["open", "quoted", "closed"]);
  const [items, currencies, plans] = await Promise.all([
    listCustomRequestsForAdmin(status),
    getEnabledCurrencies(),
    listPlans({ audience: "organizer", activeOnly: true }),
  ]);
  return (
    <div className="space-y-6">
      <div>
        <SectionHeading>Custom plan requests</SectionHeading>
        <p className="font-sans text-[13px] text-bk-body pl-[19px]">
          Organizers who used &quot;Customize your plan → Talk to sales&quot;. Look at what they asked for, set a price and send a quote. That makes a plan only they can see and buy. It then goes through the normal plan payment and approval.
        </p>
      </div>
      <FilterBar
        showSearch={false}
        className=""
        filters={[{ key: "status", label: "Status", options: [{ value: "open", label: "New" }, { value: "quoted", label: "Quoted" }, { value: "closed", label: "Closed" }] }]}
      />
      <CustomPlansManager
        items={items.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))}
        currencies={currencies}
        publicPlans={plans.filter((p) => !p.isPrivate).map((p) => ({ name: p.name, price: p.priceAmount, currency: p.priceCurrency, days: p.durationDays }))}
      />
    </div>
  );
}
