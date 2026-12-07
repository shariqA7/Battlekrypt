// Organizer analytics: the numbers (entries, confirmed revenue, fill rate, repeat players, refunds, by game / kind
// / series), the filters, over-time buckets, isolation between organizers, and the CSV exports.
// Needs a Postgres with all migrations applied (see phase8-1-test.ts).
import { prisma } from "../lib/prisma";
import { getOrganizerAnalytics, exportOrganizerCsv } from "../lib/services/organizer-analytics";
import {
  ANALYTICS_RANGES, bucketFor, bucketKeys, bucketStart, csvCell, hasAdvancedAnalytics, parseRange, pct, rangeStart, toCsv,
} from "../lib/analytics-rules";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };
const ago = (d: number) => new Date(Date.now() - d * 86400000);
const usd = (a: { summary: { revenue: { currency: string; amount: number }[] } }) => a.summary.revenue.find((m) => m.currency === "USD")?.amount ?? 0;

async function main() {
  // ---- pure rules ----
  const now = new Date("2026-12-09T12:00:00Z");
  ok("range: only known ranges, 30 days by default", parseRange("90d") === "90d" && parseRange("all") === "all" && parseRange("nonsense") === "30d" && parseRange(undefined) === "30d" && ANALYTICS_RANGES.length === 4);
  ok("range: where each one starts", rangeStart("30d", now).toISOString().slice(0, 10) === "2026-11-09" && rangeStart("365d", now).toISOString().slice(0, 10) === "2025-12-09" && rangeStart("all", now).getUTCFullYear() === 2000);
  ok("buckets: days for a month, weeks for a quarter, months beyond", bucketFor("30d") === "day" && bucketFor("90d") === "week" && bucketFor("365d") === "month" && bucketFor("all") === "month");
  ok("buckets: a week starts on Monday and a month on the 1st", bucketStart(new Date("2026-12-09T12:00:00Z"), "week").toISOString().slice(0, 10) === "2026-12-07" && bucketStart(new Date("2026-12-20T12:00:00Z"), "month").toISOString().slice(0, 10) === "2026-12-01" && bucketStart(new Date("2026-12-09T23:59:00Z"), "day").toISOString().slice(0, 10) === "2026-12-09");
  ok("buckets: every day of the range is there, quiet ones too", bucketKeys(rangeStart("30d", now), now, "day").length === 31 && bucketKeys(rangeStart("90d", now), now, "week").length >= 13 && bucketKeys(rangeStart("365d", now), now, "month").length === 13);
  ok("percent: whole over part, never divides by zero", pct(3, 4) === 75 && pct(1, 3) === 33.3 && pct(5, 0) === 0);
  ok("csv: commas, quotes and line breaks are quoted", csvCell("a,b") === '"a,b"' && csvCell('say "hi"') === '"say ""hi"""' && csvCell("two\nlines") === '"two\nlines"' && csvCell(null) === "" && csvCell(5) === "5");
  ok("csv: a cell that looks like a formula is defused", csvCell("=1+1") === "'=1+1" && csvCell("+44 20") === "'+44 20" && csvCell("-5") === "'-5" && csvCell("@SUM(A1)") === "'@SUM(A1)" && csvCell("normal") === "normal");
  const csv = toCsv([{ key: "a", label: "A" }, { key: "b", label: "B, with comma" }], [{ a: 1, b: "x" }, { a: "=evil", b: null }]);
  ok("csv: a byte-order mark for Excel, a header row, and rows ending in CRLF", csv.startsWith("\uFEFF") && csv.includes('A,"B, with comma"\r\n') && csv.includes("1,x\r\n") && csv.includes("'=evil,\r\n"));
  const free = await (async () => { await prisma.$connect(); return prisma.plan.findUniqueOrThrow({ where: { code: "organizer_free" } }); })();
  const pro = await prisma.plan.findUniqueOrThrow({ where: { code: "organizer_pro" } });
  ok("plan: advanced analytics is a paid-plan feature", !hasAdvancedAnalytics(free.limits as { advancedAnalytics?: boolean }) && hasAdvancedAnalytics(pro.limits as { advancedAnalytics?: boolean }));

  // ---- the data ----
  const users = ["oa", "ob", "p1", "p2", "p3", "p4", "p5"];
  await prisma.user.createMany({ data: users.map((u) => ({ id: u, email: `${u}@secret.example`, displayName: `Name ${u}`, phone: `+92300000${users.indexOf(u)}`, kycStatus: "approved" as const })) });
  const A = await prisma.organizerProfile.create({ data: { userId: "oa", orgName: "Org A", planCode: "organizer_pro" } });
  const B = await prisma.organizerProfile.create({ data: { userId: "ob", orgName: "Org B", planCode: "organizer_pro" } });
  const P: Record<string, string> = {};
  for (const u of ["p1", "p2", "p3", "p4", "p5"]) P[u] = (await prisma.playerProfile.create({ data: { userId: u, firstName: u, lastName: "x", birthDate: new Date("2000-01-01"), planCode: "player_basic" } })).id;
  const g1 = await prisma.game.create({ data: { name: "Game One", isApproved: true } });
  const g2 = await prisma.game.create({ data: { name: "Game Two", isApproved: true } });
  let n = 0;
  const ev = (o: { org?: string; game: string; name: string; type: "tournament" | "league" | "scrim"; fee?: number; cur?: string; cap: number; status: "draft" | "published" | "completed" | "cancelled"; days: number; seriesId?: string }) =>
    prisma.tournament.create({
      data: {
        organizerId: o.org ?? A.id, gameId: o.game, name: o.name, slug: `t-${++n}`, type: o.type, mode: "solo", maxTeamSize: 1, maxTeams: o.cap, format: "points_table",
        entryType: o.fee ? "paid" : "free", entryFeeAmount: o.fee, entryFeeCurrency: o.cur, status: o.status, startAt: ago(o.days), seriesId: o.seriesId, sessionNo: o.seriesId ? 1 : undefined,
      },
    });
  const reg = (t: string, u: string, o: { status?: "pending" | "approved" | "waitlisted" | "withdrawn"; pay?: "unpaid" | "paid" | "waived"; paid?: number; days: number; refund?: "owed" | "refunded"; notReceived?: boolean; team?: string }) =>
    prisma.registration.create({
      data: {
        tournamentId: t, playerId: o.team ? undefined : P[u], teamEntryId: o.team, status: o.status ?? "approved", paymentStatus: o.pay ?? "paid", paidAmount: o.paid, registeredAt: ago(o.days),
        approvedAt: (o.status ?? "approved") === "approved" ? ago(o.days) : undefined, refundStatus: o.refund ?? "not_applicable", refundDecidedAt: o.refund ? ago(1) : undefined,
        refundNotReceivedAt: o.notReceived ? ago(1) : undefined,
      },
    });

  const T1 = await ev({ game: g1.id, name: "Friday Cup", type: "tournament", fee: 10, cur: "USD", cap: 4, status: "completed", days: 10 });
  const T2 = await ev({ game: g1.id, name: "Night Scrim", type: "scrim", fee: 5, cur: "USD", cap: 2, status: "completed", days: 5 });
  const T3 = await ev({ game: g2.id, name: "Free League", type: "league", cap: 10, status: "completed", days: 3 });
  const T4 = await ev({ game: g2.id, name: "Cancelled Cup", type: "tournament", fee: 1000, cur: "PKR", cap: 8, status: "cancelled", days: 2 });
  const T5 = await ev({ game: g1.id, name: "Old Cup", type: "tournament", fee: 10, cur: "USD", cap: 4, status: "completed", days: 100 });
  const T6 = await ev({ game: g1.id, name: '=HYPERLINK("http://evil","click"), now', type: "tournament", cap: 4, status: "published", days: 1 });
  await ev({ game: g1.id, name: "Draft Cup", type: "tournament", fee: 10, cur: "USD", cap: 4, status: "draft", days: 1 });
  const TB = await ev({ org: B.id, game: g1.id, name: "Other Organizer Cup", type: "tournament", fee: 10, cur: "USD", cap: 4, status: "completed", days: 4 });
  void T6;

  await reg(T1.id, "p1", { paid: undefined, days: 12 }); await reg(T1.id, "p2", { days: 12 }); await reg(T1.id, "p3", { paid: 8, days: 11 });
  await reg(T1.id, "p4", { status: "pending", pay: "unpaid", days: 11 }); await reg(T1.id, "p5", { status: "waitlisted", pay: "unpaid", days: 11 });
  await reg(T2.id, "p1", { days: 6 }); await reg(T2.id, "p2", { days: 6 });
  await reg(T3.id, "p1", { pay: "waived", days: 4 });
  const team = await prisma.teamEntry.create({ data: { tournamentId: T3.id, name: "Alpha Squad" } });
  await prisma.teamMember.createMany({ data: [{ teamEntryId: team.id, playerId: P.p3 }, { teamEntryId: team.id, playerId: P.p4 }] });
  await reg(T3.id, "p3", { pay: "waived", days: 4, team: team.id });
  await reg(T4.id, "p1", { status: "withdrawn", paid: undefined, days: 3, refund: "refunded", notReceived: true });
  await reg(T4.id, "p2", { status: "approved", days: 3, refund: "owed" });
  await reg(T5.id, "p1", { days: 100 });
  await reg(TB.id, "p1", { days: 4 }); await reg(TB.id, "p2", { days: 4 }); await reg(TB.id, "p3", { days: 4 });
  const series = await prisma.scrimSeries.create({ data: { slug: "s-1", organizerId: A.id, gameId: g1.id, name: "Night Series", mode: "solo", maxTeamSize: 1, maxTeams: 2, entryType: "paid", timezone: "UTC", daysOfWeek: [1], slotTimes: ["20:00"], startDate: ago(30), skipDates: [] } });
  await prisma.tournament.update({ where: { id: T2.id }, data: { seriesId: series.id, sessionNo: 1 } });
  await prisma.seriesBooking.createMany({ data: [{ seriesId: series.id, userId: "p1", sessionCount: 1 }, { seriesId: series.id, userId: "p2", sessionCount: 1 }] });

  // ---- the last 30 days ----
  const a = await getOrganizerAnalytics(A.id, { range: "30d" }, new Date());
  ok("events: the period's events (not drafts, not older ones, not another organizer's)", a.summary.events === 5 && a.events.every((e) => !["Draft Cup", "Old Cup", "Other Organizer Cup"].includes(e.name)));
  ok("events: completed and cancelled counted", a.summary.completed === 3 && a.summary.cancelled === 1);
  ok("entries: approved entries in events that took place (7); pending shown separately", a.summary.entries === 7 && a.summary.pendingEntries === 1);
  ok("revenue: approved AND paid, at what was actually paid (10 + 10 + 8 + 5 + 5 = 38)", usd(a) === 38 && a.summary.revenue.length === 1);
  ok("revenue: a cancelled event's money, waived (free) entries and unpaid entries are not revenue", !a.summary.revenue.some((m) => m.currency === "PKR"));
  ok("fill rate: the average of entries ÷ capacity for events that took place (75, 100, 20 and an empty event at 0 -> 48.75)", a.summary.avgFill === 48.75);
  const e1 = a.events.find((e) => e.name === "Friday Cup")!;
  ok("fill rate: per event (3 of 4 = 75%) and its revenue (28)", e1.approved === 3 && e1.capacity === 4 && e1.fillRate === 75 && e1.revenue === 28 && e1.waitlisted === 1 && e1.pending === 1);
  ok("players: counts solo entries AND every member of a team entry, once each (4 people)", a.summary.uniquePlayers === 4);
  ok("players: those who joined two or more events came back (3 of 4 = 75%)", a.summary.repeatPlayers === 3 && a.summary.repeatRate === 75 && a.topRepeat[0].name === "Name p1" && a.topRepeat[0].events === 3);
  ok("players: a cancelled event doesn't make anyone a repeat player", !a.topRepeat.some((p) => p.name === "Name p2" && p.events === 3));
  ok("refunds: refunded, still owed, and 'it didn't arrive' reports", a.summary.refunded[0]?.currency === "PKR" && a.summary.refunded[0].amount === 1000 && a.summary.refundsOwed[0]?.amount === 1000 && a.summary.refundsNotReceived === 1);
  ok("by game: Game One has 3 events, 5 entries, 58.33% full, USD 38", (() => { const g = a.byGame.find((x) => x.key === "Game One")!; return g.events === 3 && g.entries === 5 && g.avgFill === 58.33 && g.revenue[0].amount === 38; })());
  ok("by game: Game Two counts only the event that took place", (() => { const g = a.byGame.find((x) => x.key === "Game Two")!; return g.events === 1 && g.entries === 2 && g.avgFill === 20 && g.revenue.length === 0; })());
  ok("by kind: tournament, scrim and league", ["tournament", "scrim", "league"].every((k) => a.byType.some((x) => x.key === k)));
  ok("series: a recurring series shows its sessions, entries, fill and bookings", a.series.length === 1 && a.series[0].name === "Night Series" && a.series[0].sessions === 1 && a.series[0].entries === 2 && a.series[0].avgFill === 100 && a.series[0].bookings === 2);
  ok("over time: day buckets, every day present, sign-ups add up (10, waiting-list entries not counted)", a.bucket === "day" && a.timeline.length >= 30 && a.timeline.reduce((n, t) => n + t.signups, 0) === 10);
  ok("over time: approved sign-ups add up (8)", a.timeline.reduce((n, t) => n + t.approved, 0) === 8);
  ok("over time: revenue per day adds up to the same USD 38", Math.round(a.timeline.reduce((n, t) => n + (t.revenue.USD ?? 0), 0) * 100) / 100 === 38 && a.currencies.join() === "USD");
  ok("over time: an old sign-up (100 days ago) is outside the 30-day range", a.timeline.reduce((n, t) => n + t.signups, 0) === 10);

  // ---- other ranges and filters ----
  const all = await getOrganizerAnalytics(A.id, { range: "all" }, new Date());
  ok("all time: includes the old event and its money (USD 48), grouped by month", all.summary.events === 6 && usd(all) === 48 && all.bucket === "month" && all.timeline.length >= 4);
  const scrims = await getOrganizerAnalytics(A.id, { range: "30d", type: "scrim" }, new Date());
  ok("filter: only scrims", scrims.summary.events === 1 && scrims.events[0].name === "Night Scrim" && usd(scrims) === 10);
  const g2only = await getOrganizerAnalytics(A.id, { range: "30d", gameId: g2.id }, new Date());
  ok("filter: only one game", g2only.summary.events === 2 && g2only.events.every((e) => e.gameName === "Game Two") && usd(g2only) === 0);
  const junk = await getOrganizerAnalytics(A.id, { range: "bogus", type: "'; DROP TABLE x;--", gameId: "x'--" }, new Date());
  ok("filter: nonsense values fall back safely (no injection, default range, unknown kind ignored)", junk.range === "30d" && junk.summary.events === 0);
  const b = await getOrganizerAnalytics(B.id, { range: "30d" }, new Date());
  ok("isolation: another organizer sees only their own event and money", b.summary.events === 1 && b.summary.entries === 3 && usd(b) === 30 && b.events[0].name === "Other Organizer Cup");
  const none = await getOrganizerAnalytics((await prisma.organizerProfile.create({ data: { userId: "p5", orgName: "Empty", planCode: "organizer_pro" } })).id, { range: "30d" }, new Date());
  ok("empty: an organizer with no events gets zeros, not errors", none.summary.events === 0 && none.summary.entries === 0 && none.summary.revenue.length === 0 && none.timeline.length >= 30 && none.events.length === 0 && none.topRepeat.length === 0);

  // ---- CSV exports ----
  const evCsv = await exportOrganizerCsv(A.id, "events", { range: "30d" }, new Date());
  ok("export events: a header, one row per event, the numbers in it", evCsv.startsWith("\uFEFFEvent,Type,Game,Mode,Starts,Status,Capacity") && evCsv.split("\r\n").filter(Boolean).length === 1 + a.events.length && evCsv.includes("Friday Cup") && /Friday Cup,tournament,Game One,solo,[^,]+,completed,4,3,1,1,75,USD,28/.test(evCsv));
  ok("export events: a name that starts with = is defused so a spreadsheet can't run it", evCsv.includes("\"'=HYPERLINK(\"\"http://evil\"\",\"\"click\"\"), now\"") && !/(^|,)=HYPERLINK/m.test(evCsv));
  const regCsv = await exportOrganizerCsv(A.id, "registrations", { range: "30d" }, new Date());
  ok("export entries: one row per entry in those events (11), with team and player names", regCsv.split("\r\n").filter(Boolean).length === 1 + 11 && regCsv.includes("Alpha Squad") && regCsv.includes("Name p1"));
  ok("export entries: never an email address or a phone number", !regCsv.includes("secret.example") && !regCsv.includes("@") && !regCsv.includes("+9230000") && !evCsv.includes("@"));
  ok("export entries: other organizers' entries never appear", !regCsv.includes("Other Organizer Cup"));
  const revCsv = await exportOrganizerCsv(A.id, "revenue", { range: "30d" }, new Date());
  ok("export revenue: sign-ups and confirmed revenue per period and currency", revCsv.startsWith("\uFEFFPeriod starting (day),Sign-ups,Approved,Currency,Confirmed revenue") && revCsv.includes(",USD,") && revCsv.split("\r\n").filter(Boolean).length === 1 + a.timeline.length);
  const typed = await exportOrganizerCsv(A.id, "events", { range: "30d", type: "scrim" }, new Date());
  ok("export: follows the filters", typed.split("\r\n").filter(Boolean).length === 2 && typed.includes("Night Scrim") && !typed.includes("Friday Cup"));

  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  await prisma.$disconnect();
  process.exit(fails ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
