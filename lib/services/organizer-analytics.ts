// Organizer analytics: registrations, confirmed revenue, fill rate, repeat players, refunds and how each
// game, event type and recurring series performs. Everything is scoped to ONE organizer's events.
//
// How the numbers are defined (shown on the page too):
//   - "Events in the period": events whose start date falls in the range (or, with no date, when they were created).
//   - Confirmed revenue: entries that are approved AND paid, in events that were not cancelled. For a discounted
//     booking this is what was actually paid per session. Refunded entries are not in it; they are shown as refunds.
//   - Over-time charts use the moment a player signed up (or the payment was confirmed), inside the range.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { bucketFor, bucketKeys, bucketStart, parseRange, pct, rangeStart, round2, toCsv, type AnalyticsRange, type Bucket } from "@/lib/analytics-rules";

export type AnalyticsFilters = { range?: unknown; gameId?: string | null; type?: string | null };
const TYPES = ["tournament", "league", "scrim"];

function scope(organizerId: string, f: AnalyticsFilters, now: Date) {
  const range = parseRange(f.range);
  const from = rangeStart(range, now);
  const gameId = f.gameId && f.gameId.length < 100 ? f.gameId : null;
  const type = f.type && TYPES.includes(f.type) ? f.type : null;
  // events in the period; the optional game / type filters
  const eventWhere = Prisma.sql`t."organizerId" = ${organizerId} AND COALESCE(t."startAt", t."createdAt") >= ${from} AND COALESCE(t."startAt", t."createdAt") <= ${now}
    ${gameId ? Prisma.sql`AND t."gameId" = ${gameId}` : Prisma.empty} ${type ? Prisma.sql`AND t."type" = ${type}::"TournamentType"` : Prisma.empty}`;
  const pastWhere = Prisma.sql`t."organizerId" = ${organizerId} ${gameId ? Prisma.sql`AND t."gameId" = ${gameId}` : Prisma.empty} ${type ? Prisma.sql`AND t."type" = ${type}::"TournamentType"` : Prisma.empty}`;
  return { range, from, gameId, type, eventWhere, pastWhere };
}

type Money = { currency: string; amount: number };
const addMoney = (list: Money[], currency: string | null, amount: number) => {
  if (!currency || !amount) return;
  const m = list.find((x) => x.currency === currency);
  if (m) m.amount = round2(m.amount + amount); else list.push({ currency, amount: round2(amount) });
};

export async function getOrganizerAnalytics(organizerId: string, filters: AnalyticsFilters = {}, now = new Date()) {
  const s = scope(organizerId, filters, now);
  const bucket: Bucket = bucketFor(s.range);

  // one row per event in the period, with its entry counts and money
  const eventRows = await prisma.$queryRaw<{
    id: string; slug: string; name: string; type: string; mode: string; status: string; startAt: Date | null; capacity: number; gameName: string;
    currency: string | null; seriesId: string | null;
    approved: number; pending: number; waitlisted: number; paidEntries: number; revenue: number; refunded: number; refundOwed: number;
  }[]>(Prisma.sql`
    SELECT t."id", t."slug", t."name", t."type"::text AS "type", t."mode"::text AS "mode", t."status"::text AS "status", t."startAt", t."maxTeams" AS "capacity",
           g."name" AS "gameName", t."entryFeeCurrency" AS "currency", t."seriesId",
           COUNT(r."id") FILTER (WHERE r."status" = 'approved')::int AS "approved",
           COUNT(r."id") FILTER (WHERE r."status" = 'pending')::int AS "pending",
           COUNT(r."id") FILTER (WHERE r."status" = 'waitlisted')::int AS "waitlisted",
           COUNT(r."id") FILTER (WHERE r."status" = 'approved' AND r."paymentStatus" = 'paid')::int AS "paidEntries",
           COALESCE(SUM(COALESCE(r."paidAmount", t."entryFeeAmount")) FILTER (WHERE r."status" = 'approved' AND r."paymentStatus" = 'paid' AND t."status" <> 'cancelled'), 0)::float AS "revenue",
           COALESCE(SUM(COALESCE(r."paidAmount", t."entryFeeAmount")) FILTER (WHERE r."refundStatus" = 'refunded'), 0)::float AS "refunded",
           COALESCE(SUM(COALESCE(r."paidAmount", t."entryFeeAmount")) FILTER (WHERE r."refundStatus" = 'owed'), 0)::float AS "refundOwed"
    FROM "Tournament" t
    JOIN "Game" g ON g."id" = t."gameId"
    LEFT JOIN "Registration" r ON r."tournamentId" = t."id"
    WHERE ${s.eventWhere} AND t."status" <> 'draft'
    GROUP BY t."id", g."name"
    ORDER BY COALESCE(t."startAt", t."createdAt") DESC
    LIMIT 500`);

  const live = eventRows.filter((e) => e.status !== "cancelled");
  const completed = eventRows.filter((e) => e.status === "completed").length;
  const cancelled = eventRows.filter((e) => e.status === "cancelled").length;
  const fills = live.filter((e) => e.capacity > 0).map((e) => pct(e.approved, e.capacity));
  const revenue: Money[] = [], refunded: Money[] = [], owed: Money[] = [];
  for (const e of eventRows) { addMoney(revenue, e.currency, e.revenue); addMoney(refunded, e.currency, e.refunded); addMoney(owed, e.currency, e.refundOwed); }

  const eventIds = eventRows.map((e) => e.id);
  // People count only for events that really took place: a cancelled event's entries were refunded or moved.
  const liveIds = live.map((e) => e.id);
  const [people, notReceived] = eventIds.length === 0 ? [[], 0] : await Promise.all([
    // every player who took part (solo entries and team members), and in how many events
    prisma.$queryRaw<{ playerId: string; name: string; events: number }[]>(Prisma.sql`
      SELECT p."id" AS "playerId", u."displayName" AS "name", COUNT(DISTINCT x."tid")::int AS "events"
      FROM (
        SELECT r."playerId" AS pid, r."tournamentId" AS tid FROM "Registration" r
          WHERE r."tournamentId" IN (${Prisma.join(liveIds.length ? liveIds : [""])}) AND r."status" = 'approved' AND r."playerId" IS NOT NULL
        UNION ALL
        SELECT tm."playerId" AS pid, r."tournamentId" AS tid FROM "Registration" r JOIN "TeamMember" tm ON tm."teamEntryId" = r."teamEntryId"
          WHERE r."tournamentId" IN (${Prisma.join(liveIds.length ? liveIds : [""])}) AND r."status" = 'approved'
      ) x
      JOIN "PlayerProfile" p ON p."id" = x.pid JOIN "User" u ON u."id" = p."userId"
      GROUP BY p."id", u."displayName"`),
    prisma.registration.count({ where: { tournamentId: { in: eventIds }, refundNotReceivedAt: { not: null } } }),
  ]);
  const repeat = people.filter((p) => p.events >= 2);

  // over time: sign-ups, and confirmed payments, inside the range
  const dateTrunc = bucket;
  const signups = await prisma.$queryRaw<{ bucket: Date; total: number; approved: number }[]>(Prisma.sql`
    SELECT date_trunc(${dateTrunc}, r."registeredAt") AS "bucket", COUNT(*)::int AS "total", COUNT(*) FILTER (WHERE r."status" = 'approved')::int AS "approved"
    FROM "Registration" r JOIN "Tournament" t ON t."id" = r."tournamentId"
    WHERE ${s.pastWhere} AND r."registeredAt" >= ${s.from} AND r."registeredAt" <= ${now} AND r."status" <> 'waitlisted'
    GROUP BY 1 ORDER BY 1`);
  const paid = await prisma.$queryRaw<{ bucket: Date; currency: string; amount: number }[]>(Prisma.sql`
    SELECT date_trunc(${dateTrunc}, COALESCE(r."approvedAt", r."registeredAt")) AS "bucket", t."entryFeeCurrency" AS "currency",
           SUM(COALESCE(r."paidAmount", t."entryFeeAmount"))::float AS "amount"
    FROM "Registration" r JOIN "Tournament" t ON t."id" = r."tournamentId"
    WHERE ${s.pastWhere} AND r."status" = 'approved' AND r."paymentStatus" = 'paid' AND t."status" <> 'cancelled' AND t."entryFeeCurrency" IS NOT NULL
      AND COALESCE(r."approvedAt", r."registeredAt") >= ${s.from} AND COALESCE(r."approvedAt", r."registeredAt") <= ${now}
    GROUP BY 1, 2 ORDER BY 1`);
  const keys = bucketKeys(s.from.getUTCFullYear() < 2001 ? new Date(Math.min(...[now.getTime(), ...signups.map((x) => x.bucket.getTime()), ...paid.map((x) => x.bucket.getTime())])) : s.from, now, bucket);
  const sMap = new Map(signups.map((x) => [bucketStart(x.bucket, bucket).toISOString().slice(0, 10), x]));
  const currencies = [...new Set(paid.map((x) => x.currency))];
  const timeline = keys.map((k) => ({
    bucket: k, signups: sMap.get(k)?.total ?? 0, approved: sMap.get(k)?.approved ?? 0,
    revenue: Object.fromEntries(currencies.map((c) => [c, round2(paid.filter((x) => x.currency === c && bucketStart(x.bucket, bucket).toISOString().slice(0, 10) === k).reduce((n, x) => n + x.amount, 0))])),
  }));

  // by game, by kind of event, and by recurring series
  const group = <K extends string>(key: (e: (typeof eventRows)[number]) => K) => {
    const m = new Map<K, { key: K; events: number; entries: number; fill: number[]; revenue: Money[] }>();
    for (const e of live) {
      const g = m.get(key(e)) ?? { key: key(e), events: 0, entries: 0, fill: [], revenue: [] };
      g.events++; g.entries += e.approved; if (e.capacity > 0) g.fill.push(pct(e.approved, e.capacity)); addMoney(g.revenue, e.currency, e.revenue);
      m.set(key(e), g);
    }
    return [...m.values()].map((g) => ({ key: g.key, events: g.events, entries: g.entries, avgFill: g.fill.length ? round2(g.fill.reduce((n, x) => n + x, 0) / g.fill.length) : 0, revenue: g.revenue })).sort((a, b) => b.entries - a.entries);
  };
  const seriesIds = [...new Set(live.map((e) => e.seriesId).filter((x): x is string => !!x))];
  const seriesInfo = seriesIds.length ? await prisma.scrimSeries.findMany({ where: { id: { in: seriesIds } }, select: { id: true, name: true } }) : [];
  const seriesBookings = seriesIds.length ? await prisma.seriesBooking.groupBy({ by: ["seriesId", "status"], where: { seriesId: { in: seriesIds } }, _count: { _all: true } }) : [];
  const seriesRows = seriesInfo.map((si) => {
    const ev = live.filter((e) => e.seriesId === si.id);
    const rev: Money[] = []; ev.forEach((e) => addMoney(rev, e.currency, e.revenue));
    const fill = ev.filter((e) => e.capacity > 0).map((e) => pct(e.approved, e.capacity));
    return {
      id: si.id, name: si.name, sessions: ev.length, entries: ev.reduce((n, e) => n + e.approved, 0), avgFill: fill.length ? round2(fill.reduce((n, x) => n + x, 0) / fill.length) : 0, revenue: rev,
      bookings: seriesBookings.filter((b) => b.seriesId === si.id).reduce((n, b) => n + b._count._all, 0),
    };
  }).sort((a, b) => b.entries - a.entries);

  const totalEntries = live.reduce((n, e) => n + e.approved, 0);
  return {
    range: s.range as AnalyticsRange, bucket, from: s.from, gameId: s.gameId, type: s.type,
    summary: {
      events: eventRows.length, completed, cancelled, entries: totalEntries, pendingEntries: live.reduce((n, e) => n + e.pending, 0),
      uniquePlayers: people.length, repeatPlayers: repeat.length, repeatRate: pct(repeat.length, people.length),
      avgFill: fills.length ? round2(fills.reduce((n, x) => n + x, 0) / fills.length) : 0, revenue, refunded, refundsOwed: owed, refundsNotReceived: notReceived,
    },
    timeline, currencies,
    events: eventRows.map((e) => ({ ...e, fillRate: e.capacity > 0 ? pct(e.approved, e.capacity) : 0 })),
    byGame: group((e) => e.gameName), byType: group((e) => e.type), series: seriesRows,
    topRepeat: repeat.sort((a, b) => b.events - a.events || a.name.localeCompare(b.name)).slice(0, 10).map((p) => ({ name: p.name, events: p.events })),
  };
}

// ---- CSV exports (no emails or phone numbers: names and money only) ----
export type ExportKind = "events" | "registrations" | "revenue";

export async function exportOrganizerCsv(organizerId: string, kind: ExportKind, filters: AnalyticsFilters = {}, now = new Date()) {
  const s = scope(organizerId, filters, now);
  if (kind === "events") {
    const a = await getOrganizerAnalytics(organizerId, filters, now);
    return toCsv(
      [
        { key: "name", label: "Event" }, { key: "type", label: "Type" }, { key: "gameName", label: "Game" }, { key: "mode", label: "Mode" }, { key: "startAt", label: "Starts" },
        { key: "status", label: "Status" }, { key: "capacity", label: "Capacity" }, { key: "approved", label: "Approved entries" }, { key: "pending", label: "Pending entries" },
        { key: "waitlisted", label: "Waiting list" }, { key: "fillRate", label: "Fill rate %" }, { key: "currency", label: "Currency" }, { key: "revenue", label: "Confirmed revenue" },
        { key: "refunded", label: "Refunded" }, { key: "refundOwed", label: "Refunds still owed" },
      ],
      a.events as unknown as Record<string, unknown>[],
    );
  }
  if (kind === "revenue") {
    const a = await getOrganizerAnalytics(organizerId, filters, now);
    const rows = a.timeline.flatMap((t) => (a.currencies.length ? a.currencies : ["—"]).map((c) => ({ period: t.bucket, signups: t.signups, approved: t.approved, currency: c === "—" ? "" : c, revenue: c === "—" ? "" : t.revenue[c] ?? 0 })));
    return toCsv([{ key: "period", label: `Period starting (${a.bucket})` }, { key: "signups", label: "Sign-ups" }, { key: "approved", label: "Approved" }, { key: "currency", label: "Currency" }, { key: "revenue", label: "Confirmed revenue" }], rows);
  }
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>(Prisma.sql`
    SELECT t."name" AS "event", t."startAt" AS "starts", g."name" AS "game",
           COALESCE(te."name", u."displayName", '') AS "entry", r."status"::text AS "status", r."paymentStatus"::text AS "payment",
           COALESCE(r."paidAmount", t."entryFeeAmount")::float AS "amount", t."entryFeeCurrency" AS "currency",
           r."registeredAt" AS "registered", r."approvedAt" AS "approved", r."refundStatus"::text AS "refund", r."paymentReference" AS "reference"
    FROM "Registration" r
    JOIN "Tournament" t ON t."id" = r."tournamentId" JOIN "Game" g ON g."id" = t."gameId"
    LEFT JOIN "TeamEntry" te ON te."id" = r."teamEntryId"
    LEFT JOIN "PlayerProfile" p ON p."id" = r."playerId" LEFT JOIN "User" u ON u."id" = p."userId"
    WHERE ${s.eventWhere} AND t."status" <> 'draft'
    ORDER BY COALESCE(t."startAt", t."createdAt") DESC, r."registeredAt" DESC
    LIMIT 20000`);
  return toCsv(
    [
      { key: "event", label: "Event" }, { key: "starts", label: "Starts" }, { key: "game", label: "Game" }, { key: "entry", label: "Team or player" }, { key: "status", label: "Entry status" },
      { key: "payment", label: "Payment" }, { key: "amount", label: "Amount" }, { key: "currency", label: "Currency" }, { key: "registered", label: "Signed up" }, { key: "approved", label: "Approved" },
      { key: "refund", label: "Refund" }, { key: "reference", label: "Transaction ID" },
    ],
    rows,
  );
}
