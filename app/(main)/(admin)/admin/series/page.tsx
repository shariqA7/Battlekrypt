import Link from "next/link";
import { requireAdminPage } from "@/lib/admin-page";
import { listBookingsForAdmin, listSeriesForAdmin } from "@/lib/services/scrim-series";
import { formatMoney } from "@/lib/money";
import { Panel, SectionHeading } from "@/components/ui/Panel";
import SeriesAdminActions from "./SeriesAdminActions";

export default async function AdminSeriesPage({ searchParams }: { searchParams: Promise<{ status?: string; series?: string }> }) {
  await requireAdminPage("series");
  const sp = await searchParams;
  const status = ["active", "paused", "ended"].includes(sp.status ?? "") ? sp.status! : "";
  const [items, bookings] = await Promise.all([listSeriesForAdmin(status || null), sp.series ? listBookingsForAdmin(sp.series) : Promise.resolve(null)]);
  const chip = (active: boolean) => `font-sans text-[12px] px-3 py-1.5 border ${active ? "border-bk-gold-from text-bk-gold-light" : "border-bk-border text-bk-body hover:text-bk-heading"}`;
  const money = (n: number, c: string | null) => (c ? formatMoney(n, c) : "free");

  return (
    <div className="space-y-6">
      <div>
        <SectionHeading>Scrim series</SectionHeading>
        <p className="font-sans text-[13px] text-bk-body pl-[19px]">
          Every recurring scrim series on the platform. Pause or end one if there is a problem (the organizer is told). Open a series to see its bookings.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {[["", "All"], ["active", "Running"], ["paused", "Paused"], ["ended", "Ended"]].map(([k, l]) => (
          <Link key={k} href={k ? `/admin/series?status=${k}` : "/admin/series"} className={chip(status === k)}>{l}</Link>
        ))}
      </div>

      {items.length === 0 && <p className="font-sans text-[13px] text-bk-muted">No series here.</p>}
      <div className="space-y-3">
        {items.map((s) => (
          <Panel key={s.id} className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-sans font-bold text-bk-heading text-[14px]">
                  {s.name} <span className="font-normal text-bk-muted">· {s.organizer}</span>
                </p>
                <p className="font-sans text-[12px] text-bk-muted mt-0.5">
                  {s.game} · {s.mode} · {s.schedule} ({s.timezone}) · {s.entryType === "paid" ? `${money(s.fee ?? 0, s.currency)} per session` : "free"}
                </p>
                <p className="font-sans text-[12px] text-bk-body mt-1">
                  {s.sessions} sessions made, {s.upcoming} upcoming · bookings: {s.pendingBookings} waiting ({money(s.pendingAmount, s.currency)}), {s.approvedBookings} approved ({money(s.approvedAmount, s.currency)})
                </p>
                {s.lastError && <p className="font-sans text-[12px] text-bk-live mt-1" role="alert">Automatic update stopped: {s.lastError}</p>}
              </div>
              <span className="font-sans text-[11px] uppercase tracking-[0.8px] text-bk-gold-light">{s.status}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-3">
              <Link href={`/scrims/${s.slug}`} className="font-sans text-[12px] text-bk-gold-light underline">Public page</Link>
              <Link href={sp.series === s.id ? "/admin/series" : `/admin/series?series=${s.id}`} className="font-sans text-[12px] text-bk-gold-light underline">{sp.series === s.id ? "Hide bookings" : "Bookings"}</Link>
              <SeriesAdminActions id={s.id} status={s.status} />
            </div>
            {sp.series === s.id && bookings && (
              <div className="mt-3 border-t border-bk-border pt-3">
                {bookings.length === 0 ? <p className="font-sans text-[12px] text-bk-muted">No bookings yet.</p> : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left font-sans text-[12px]">
                      <thead className="text-bk-muted"><tr><th className="pr-4 py-1">Payer</th><th className="pr-4">Sessions</th><th className="pr-4">Total</th><th className="pr-4">Status</th><th className="pr-4">Transaction</th><th>Booked</th></tr></thead>
                      <tbody>
                        {bookings.map((b) => (
                          <tr key={b.id} className="border-t border-bk-border/50 text-bk-body">
                            <td className="pr-4 py-1">{b.payer}{b.payerEmail ? <span className="text-bk-muted"> · {b.payerEmail}</span> : null}</td>
                            <td className="pr-4">{b.sessionCount}</td>
                            <td className="pr-4 font-mono">{money(b.total, b.currency)}{b.discountPercent ? ` (−${b.discountPercent}%)` : ""}</td>
                            <td className="pr-4">{b.status}</td>
                            <td className="pr-4 font-mono">{b.reference ?? "—"}</td>
                            <td>{b.createdAt.toISOString().slice(0, 10)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </Panel>
        ))}
      </div>
    </div>
  );
}
