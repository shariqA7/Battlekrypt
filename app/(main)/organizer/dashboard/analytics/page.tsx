import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { resolvePlan } from "@/lib/plans";
import { getOrganizerAnalytics } from "@/lib/services/organizer-analytics";
import { ANALYTICS_RANGES, ANALYTICS_TYPES, RANGE_LABEL, hasAdvancedAnalytics, parseRange } from "@/lib/analytics-rules";
import { formatMoney } from "@/lib/money";
import { Panel, SectionHeading } from "@/components/ui/Panel";
import BarChart from "@/components/ui/BarChart";

export const metadata = { title: "Analytics" };
const money = (list: { currency: string; amount: number }[]) => (list.length ? list.map((m) => formatMoney(m.amount, m.currency)).join(" + ") : "0");

export default async function OrganizerAnalyticsPage({ searchParams }: { searchParams: Promise<{ range?: string; game?: string; type?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirectTo=/organizer/dashboard/analytics");
  const org = await prisma.organizerProfile.findUnique({ where: { userId: user.id } });
  if (!org) redirect("/organizer/register");

  const plan = await resolvePlan("organizer", org);
  const advanced = hasAdvancedAnalytics(plan.limits);
  const sp = await searchParams;
  const range = advanced ? parseRange(sp.range) : "30d";
  const a = await getOrganizerAnalytics(org.id, advanced ? { range, gameId: sp.game ?? null, type: sp.type ?? null } : { range: "30d" });
  const games = advanced ? await prisma.game.findMany({ where: { tournaments: { some: { organizerId: org.id } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];

  const q = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const cur: Record<string, string | undefined> = { range, game: sp.game, type: sp.type, ...over };
    for (const [k, v] of Object.entries(cur)) if (v) p.set(k, v);
    return `/organizer/dashboard/analytics?${p.toString()}`;
  };
  const chip = (active: boolean) => `font-sans text-[12px] px-3 py-1.5 border ${active ? "border-bk-gold-from text-bk-gold-light" : "border-bk-border text-bk-body hover:text-bk-heading"}`;
  const exportHref = (kind: string) => `/api/organizer/analytics/export?kind=${kind}&range=${range}${sp.game ? `&game=${encodeURIComponent(sp.game)}` : ""}${sp.type ? `&type=${sp.type}` : ""}`;
  const card = (label: string, value: string, sub?: string) => (
    <Panel className="p-4">
      <p className="font-sans text-[11px] tracking-[0.8px] uppercase text-bk-muted">{label}</p>
      <p className="font-mono text-[20px] text-bk-heading mt-1">{value}</p>
      {sub && <p className="font-sans text-[11px] text-bk-muted mt-0.5">{sub}</p>}
    </Panel>
  );
  const s = a.summary;

  return (
    <main className="bk-glass-page flex-1 px-5 sm:px-6 py-10 max-w-4xl mx-auto w-full">
      <Link href="/organizer/dashboard" className="font-sans text-[12px] text-bk-gold-light hover:underline">← Dashboard</Link>
      <div className="mt-3 mb-2"><SectionHeading>Analytics</SectionHeading></div>
      <p className="font-sans text-[13px] text-bk-body pl-[19px] mb-5">
        {advanced ? "How your events are doing: sign-ups, money, how full they get, who comes back, and refunds." : "A quick look at the last 30 days. Advanced analytics come with a paid plan."}
      </p>

      {advanced && (
        <div className="space-y-3 mb-6">
          <div className="flex flex-wrap gap-2">
            {ANALYTICS_RANGES.map((r) => <Link key={r} href={q({ range: r })} className={chip(range === r)}>{RANGE_LABEL[r]}</Link>)}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={q({ type: null })} className={chip(!sp.type)}>All kinds</Link>
            {ANALYTICS_TYPES.map((t) => <Link key={t} href={q({ type: t })} className={chip(sp.type === t)}>{t === "tournament" ? "Tournaments" : t === "league" ? "Leagues" : "Scrims"}</Link>)}
          </div>
          {games.length > 1 && (
            <div className="flex flex-wrap gap-2">
              <Link href={q({ game: null })} className={chip(!sp.game)}>All games</Link>
              {games.map((g) => <Link key={g.id} href={q({ game: g.id })} className={chip(sp.game === g.id)}>{g.name}</Link>)}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-8">
        {card("Events", String(s.events), `${s.completed} completed${s.cancelled ? `, ${s.cancelled} cancelled` : ""}`)}
        {card("Approved entries", String(s.entries), s.pendingEntries ? `${s.pendingEntries} waiting for you` : undefined)}
        {card("Confirmed revenue", money(s.revenue), "approved and paid")}
        {advanced && card("Average fill", `${s.avgFill}%`, "entries ÷ capacity")}
        {advanced && card("Players", String(s.uniquePlayers), `${s.repeatPlayers} came back (${s.repeatRate}%)`)}
        {advanced && card("Refunds", money(s.refunded), s.refundsOwed.length ? `${money(s.refundsOwed)} still owed` : "nothing owed")}
      </div>

      {!advanced ? (
        <Panel className="p-5">
          <p className="font-sans font-bold text-bk-heading text-[15px] mb-1">Advanced analytics</p>
          <p className="font-sans text-[13px] text-bk-body mb-3">
            See sign-ups and revenue over time, how full every event gets, which players come back, refunds, and how each game, event kind and recurring series performs. Export everything to a spreadsheet.
          </p>
          <Link href="/plans" className="inline-block bg-white text-bk-bg font-sans font-bold text-[12px] tracking-[0.8px] uppercase px-5 py-2.5">See plans</Link>
        </Panel>
      ) : (
        <div className="space-y-8">
          <section>
            <h2 className="font-sans font-bold text-bk-heading text-[15px] mb-2">Sign-ups over time</h2>
            <Panel className="p-4"><BarChart label="Sign-ups over time" data={a.timeline.map((t) => ({ label: t.bucket, value: t.signups }))} /></Panel>
          </section>

          {a.currencies.map((c) => (
            <section key={c}>
              <h2 className="font-sans font-bold text-bk-heading text-[15px] mb-2">Confirmed revenue over time ({c})</h2>
              <Panel className="p-4"><BarChart label={`Revenue in ${c}`} data={a.timeline.map((t) => ({ label: t.bucket, value: t.revenue[c] ?? 0 }))} format={(n) => formatMoney(n, c)} /></Panel>
            </section>
          ))}

          <section>
            <h2 className="font-sans font-bold text-bk-heading text-[15px] mb-2">How full your events get</h2>
            <Panel className="p-0 overflow-x-auto">
              <table className="w-full text-left font-sans text-[12px]">
                <thead className="text-bk-muted"><tr><th className="p-3">Event</th><th>Starts</th><th>Entries</th><th>Fill</th><th>Revenue</th></tr></thead>
                <tbody>
                  {a.events.length === 0 && <tr><td className="p-3 text-bk-muted" colSpan={5}>No events in this period.</td></tr>}
                  {a.events.slice(0, 50).map((e) => (
                    <tr key={e.id} className="border-t border-bk-border/50 text-bk-body">
                      <td className="p-3"><Link href={`/organizer/dashboard/tournaments/${e.id}`} className="hover:underline">{e.name}</Link><span className="text-bk-muted"> · {e.gameName}{e.status === "cancelled" ? " · cancelled" : ""}</span></td>
                      <td className="whitespace-nowrap">{e.startAt ? e.startAt.toISOString().slice(0, 10) : "—"}</td>
                      <td className="font-mono">{e.approved}/{e.capacity}</td>
                      <td className="font-mono">{e.fillRate}%</td>
                      <td className="font-mono">{e.currency && e.revenue ? formatMoney(e.revenue, e.currency) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
            {a.events.length > 50 && <p className="font-sans text-[11px] text-bk-muted mt-1">Showing 50 of {a.events.length}. Export for the full list.</p>}
          </section>

          <section className="grid sm:grid-cols-2 gap-4">
            {[["By game", a.byGame], ["By kind of event", a.byType]].map(([title, rows]) => (
              <Panel key={title as string} className="p-4">
                <p className="font-sans font-bold text-bk-heading text-[14px] mb-2">{title as string}</p>
                {(rows as typeof a.byGame).length === 0 && <p className="font-sans text-[12px] text-bk-muted">Nothing yet.</p>}
                {(rows as typeof a.byGame).map((r) => (
                  <p key={r.key} className="font-sans text-[12px] text-bk-body flex justify-between gap-3 border-b border-bk-border/40 py-1">
                    <span className="capitalize">{r.key}</span><span className="font-mono text-bk-heading">{r.events} events · {r.entries} entries · {r.avgFill}% · {money(r.revenue)}</span>
                  </p>
                ))}
              </Panel>
            ))}
          </section>

          {a.series.length > 0 && (
            <section>
              <h2 className="font-sans font-bold text-bk-heading text-[15px] mb-2">Recurring series</h2>
              <Panel className="p-4">
                {a.series.map((r) => (
                  <p key={r.id} className="font-sans text-[12px] text-bk-body flex justify-between gap-3 border-b border-bk-border/40 py-1">
                    <span>{r.name}</span><span className="font-mono text-bk-heading">{r.sessions} sessions · {r.entries} entries · {r.avgFill}% full · {r.bookings} bookings · {money(r.revenue)}</span>
                  </p>
                ))}
              </Panel>
            </section>
          )}

          <section className="grid sm:grid-cols-2 gap-4">
            <Panel className="p-4">
              <p className="font-sans font-bold text-bk-heading text-[14px] mb-2">Players who come back</p>
              {a.topRepeat.length === 0 ? <p className="font-sans text-[12px] text-bk-muted">No one has joined two events yet in this period.</p> : a.topRepeat.map((p, i) => (
                <p key={i} className="font-sans text-[12px] text-bk-body flex justify-between border-b border-bk-border/40 py-1"><span>{p.name}</span><span className="font-mono text-bk-heading">{p.events} events</span></p>
              ))}
            </Panel>
            <Panel className="p-4">
              <p className="font-sans font-bold text-bk-heading text-[14px] mb-2">Refunds</p>
              <p className="font-sans text-[12px] text-bk-body">Refunded: <span className="font-mono text-bk-heading">{money(s.refunded)}</span></p>
              <p className="font-sans text-[12px] text-bk-body mt-1">Still owed: <span className="font-mono text-bk-heading">{money(s.refundsOwed)}</span></p>
              <p className="font-sans text-[12px] text-bk-body mt-1">Players who said it didn&apos;t arrive: <span className="font-mono text-bk-heading">{s.refundsNotReceived}</span></p>
            </Panel>
          </section>

          <section>
            <h2 className="font-sans font-bold text-bk-heading text-[15px] mb-2">Export to a spreadsheet</h2>
            <div className="flex flex-wrap gap-2">
              {[["events", "Events"], ["registrations", "Entries"], ["revenue", "Sign-ups and revenue over time"]].map(([k, l]) => (
                <a key={k} href={exportHref(k)} className="border border-bk-border text-bk-heading font-sans text-[12px] px-4 h-[34px] inline-flex items-center hover:border-bk-gold-light/60">{l} (CSV)</a>
              ))}
            </div>
            <p className="font-sans text-[11px] text-bk-muted mt-2">Exports follow the filters above. They list names and money, never emails or phone numbers.</p>
          </section>
          <p className="font-sans text-[11px] text-bk-muted">Events are counted by their start date. The charts use the day players signed up or their payment was confirmed. Revenue counts approved, paid entries in events that were not cancelled. Refunds are shown separately.</p>
        </div>
      )}
    </main>
  );
}
