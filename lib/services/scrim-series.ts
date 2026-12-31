// Recurring scrim series. An organizer on a paid plan sets a schedule once (which days, which start
// times, until when or non-stop). A daily job (and the moment the series is created) turns it into
// ordinary scrim events about two weeks ahead. Each event is a normal Tournament: its own room,
// registrations, payments and results. The rules live in lib/scrim-series-rules.ts.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { parsePrizeTiers } from "@/lib/prize-tier-rules";
import { replacePrizeTiers } from "@/lib/services/prize-tiers";
import { notify } from "@/lib/services/notifications";
import { resolvePlan } from "@/lib/plans";
import { makeTournamentSlug } from "@/lib/slug";
import { parseRuleList } from "@/lib/rules";
import { createTournament, publishTournament } from "@/lib/services/tournaments";
import { PlanLimitError, assertOrganizerCanCreateTournament } from "@/lib/services/plan-gates";
import { TrustLimitError, checkOrganizerTrust } from "@/lib/services/organizer-trust";
import {
  SERIES_HORIZON_DAYS, dateInZone, describeSchedule, occurrences, validateSeries, type Schedule,
} from "@/lib/scrim-series-rules";
import { prepareRulesForCreate } from "@/lib/services/rules";

const toDateStr = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (date: string, n: number) => toDateStr(new Date(asDate(date).getTime() + n * 86400000));

type SeriesRow = Prisma.ScrimSeriesGetPayload<object>;
const scheduleOf = (s: SeriesRow): Schedule => ({
  timezone: s.timezone, daysOfWeek: s.daysOfWeek, slotTimes: s.slotTimes,
  startDate: toDateStr(s.startDate), endDate: s.endDate ? toDateStr(s.endDate) : null, skipDates: s.skipDates,
});

/** The rules a series applies: structured rules if it has them, otherwise the older one-rule-per-line text. */
function effectiveRules(series: Pick<SeriesRow, "rules" | "rulesText">) {
  return parseRuleList(Array.isArray(series.rules) ? series.rules : (series.rulesText ?? "").split(/\r?\n/).filter((l) => l.trim()));
}
function prizeOf(series: Pick<SeriesRow, "prizePoolAmount" | "prizePoolCurrency" | "prizeTiers">) {
  const tiers = parsePrizeTiers(series.prizeTiers);
  return {
    pool: series.prizePoolAmount ? Number(series.prizePoolAmount.toString()) : null, currency: series.prizePoolCurrency,
    tiers: tiers.ok ? tiers.tiers : [],
  };
}

function sessionName(series: SeriesRow, date: string, time: string, slotsPerDay: number) {
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(asDate(date));
  const [h, m] = time.split(":").map(Number);
  const clock = `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  void slotsPerDay;
  return `${series.name} · ${day} · ${clock}`.slice(0, 120);
}

// ------------------------------------------------------------
// Create
// ------------------------------------------------------------
export async function createSeries(userId: string, raw: Record<string, unknown>) {
  const organizer = await prisma.organizerProfile.findUnique({ where: { userId }, include: { user: { select: { kycStatus: true } } } });
  if (!organizer) return { error: "not_organizer" as const, message: "Only organizers can create a series." };
  if (organizer.user.kycStatus !== "approved") {
    return { error: "organizer_not_approved" as const, message: "Your organizer account must be approved before you can run events." };
  }

  const { limits } = await resolvePlan("organizer", organizer);
  const active = await prisma.scrimSeries.count({ where: { organizerId: organizer.id, status: { not: "ended" } } });
  const v = validateSeries(raw, limits, active);
  if (!v.ok) return { error: "validation_error" as const, message: v.message };
  const d = v.value;

  const game = await prisma.game.findUnique({ where: { id: d.gameId }, select: { id: true } });
  if (!game) return { error: "validation_error" as const, message: "That game doesn't exist." };

  // Fail now (not on the first generated day) if the plan's game limit or the new-organizer caps would block it.
  try {
    await assertOrganizerCanCreateTournament(organizer, d.gameId, { skipMonthly: true });
  } catch (e) {
    if (e instanceof PlanLimitError) return { error: "plan_limit" as const, message: e.message };
    throw e;
  }
  const trust = await checkOrganizerTrust({
    organizerId: organizer.id, entryType: d.entryType,
    entryFee: d.entryFeeAmount && d.entryFeeCurrency ? { amount: d.entryFeeAmount, currency: d.entryFeeCurrency } : null,
    prizePool: d.prizePoolAmount && d.prizePoolCurrency ? { amount: d.prizePoolAmount, currency: d.prizePoolCurrency } : null, maxTeams: d.maxTeams,
  });
  if (!trust.ok) return { error: "trust_limit" as const, message: trust.message };

  const series = await prisma.scrimSeries.create({
    data: {
      slug: makeTournamentSlug(d.name), organizerId: organizer.id, gameId: d.gameId, name: d.name, description: d.description,
      bannerUrl: d.bannerUrl, mode: d.mode, maxTeamSize: d.maxTeamSize, maxTeams: d.maxTeams, playersPerRoom: d.playersPerRoom,
      entryType: d.entryType, entryFeeAmount: d.entryFeeAmount, entryFeeCurrency: d.entryFeeCurrency,
      paymentInstructions: d.paymentInstructions, rulesText: d.rulesText, country: d.country,
      timezone: d.timezone, daysOfWeek: d.daysOfWeek, slotTimes: d.slotTimes, startDate: asDate(d.startDate),
      endDate: d.endDate ? asDate(d.endDate) : null, skipDates: d.skipDates,
      discountTiers: d.discountTiers.length > 0 ? d.discountTiers : undefined,
      prizePoolAmount: d.prizePoolAmount, prizePoolCurrency: d.prizePoolCurrency,
      prizeTiers: d.prizeTiers.length > 0 ? (d.prizeTiers as unknown as Prisma.InputJsonValue) : undefined,
      rules: d.rules.length > 0 ? d.rules.map((r) => ({ title: r.title, description: r.description, action: r.action, penaltyPoints: r.penaltyPoints, suggestedRuleId: r.suggestedRuleId })) : undefined,
    },
  });
  const generated = await generateSessions(series.id);
  return { data: { id: series.id, slug: series.slug, ...generated } };
}

// ------------------------------------------------------------
// Generate the next sessions (safe to run again and again)
// ------------------------------------------------------------
export async function generateSessions(seriesId: string, now = new Date()) {
  const series = await prisma.scrimSeries.findUnique({ where: { id: seriesId }, include: { organizer: { select: { id: true } } } });
  if (!series || series.status !== "active") return { created: 0, error: null as string | null };

  const sched = scheduleOf(series);
  const today = dateInZone(now, series.timezone);
  const horizon = addDays(today, SERIES_HORIZON_DAYS);
  const wanted = occurrences(sched, today, horizon).filter((o) => o.startAt > now);

  // A session is identified by its start time. Its number is only an order: new sessions take the next
  // free number, so editing the schedule can never collide with the numbers of earlier sessions.
  const existing = await prisma.tournament.findMany({ where: { seriesId }, select: { sessionNo: true, startAt: true } });
  const have = new Set(existing.map((t) => t.startAt?.getTime()));
  // A postponed session left its old time slot on purpose: don't fill it with a new session.
  const postponed = await prisma.tournamentPostponement.findMany({ where: { tournament: { seriesId } }, select: { fromStartAt: true } });
  for (const p of postponed) have.add(p.fromStartAt.getTime());
  let nextNo = existing.reduce((m, t) => Math.max(m, t.sessionNo ?? 0), 0) + 1;
  const rules = effectiveRules(series);
  const prize = prizeOf(series);
  let created = 0;
  let error: string | null = null;

  for (const o of wanted) {
    if (have.has(o.startAt.getTime())) continue;
    const sessionNo = nextNo++;
    let draftId: string | null = null;
    try {
      const t = await createTournament({
        organizerId: series.organizerId, gameId: series.gameId, name: sessionName(series, o.date, o.time, series.slotTimes.length),
        description: series.description ?? undefined, bannerUrl: series.bannerUrl ?? undefined, type: "scrim", mode: series.mode,
        maxTeamSize: series.maxTeamSize, maxTeams: series.maxTeams, playersPerRoom: series.playersPerRoom ?? undefined,
        format: "points_table", entryType: series.entryType,
        entryFeeAmount: series.entryFeeAmount ? Number(series.entryFeeAmount.toString()) : undefined,
        entryFeeCurrency: series.entryFeeCurrency ?? undefined, paymentInstructions: series.paymentInstructions ?? undefined,
        country: series.country, rules: rules.ok ? rules.value : undefined, startAt: o.startAt, seriesId, sessionNo,
        ...(prize.pool && prize.currency ? { prizePoolAmount: prize.pool, prizePoolCurrency: prize.currency, prizeTiers: prize.tiers } : {}),
      });
      draftId = t.id;
      const pub = await publishTournament(t.id, series.organizerId);
      if ("error" in pub && pub.error) {
        await prisma.tournament.delete({ where: { id: t.id } }).catch(() => undefined);
        error = ("message" in pub && pub.message) || `Could not publish a session (${pub.error}).`;
        break;
      }
      created++;
    } catch (e) {
      if (draftId) await prisma.tournament.delete({ where: { id: draftId } }).catch(() => undefined);
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue; // another run made it first
      error = e instanceof PlanLimitError || e instanceof TrustLimitError ? e.message : "Could not create a session.";
      break;
    }
  }

  const finished = sched.endDate !== null && sched.endDate < today && !(await prisma.tournament.count({
    where: { seriesId, startAt: { gt: now }, status: { notIn: ["cancelled", "completed"] } },
  }));
  await prisma.scrimSeries.update({
    where: { id: seriesId },
    data: { lastGeneratedAt: now, lastError: error, ...(finished ? { status: "ended" as const } : {}) },
  });
  return { created, error };
}

/** The daily job: top up every running series. One failing series never stops the others. */
export async function generateAllSeries(now = new Date()) {
  const all = await prisma.scrimSeries.findMany({ where: { status: "active" }, select: { id: true } });
  let created = 0, failed = 0;
  for (const s of all) {
    try {
      const r = await generateSessions(s.id, now);
      created += r.created;
      if (r.error) failed++;
    } catch {
      failed++;
    }
  }
  return { series: all.length, created, failed };
}

// ------------------------------------------------------------
// Edit a series
// ------------------------------------------------------------
// What an organizer can change. The game, the mode, the team size, free-or-paid and the start date are fixed.
const EDITABLE = [
  "name", "description", "bannerUrl", "maxTeams", "playersPerRoom", "entryFeeAmount", "entryFeeCurrency", "paymentInstructions",
  "rulesText", "country", "timezone", "daysOfWeek", "slotTimes", "endDate", "skipDates", "discountTiers",
  "prizePoolAmount", "prizePoolCurrency", "prizeTiers", "rules",
] as const;

const OPEN_STATUSES = ["published", "registration_open"] as const;
const ACTIVE_REG = ["pending", "approved", "waitlisted"] as const;

const clockIn = (at: Date, tz: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);

/**
 * Edit a series. The change applies to FUTURE sessions nobody has joined yet, and to everything generated
 * from now on. A session that already has players keeps exactly what they signed up for (its price, its
 * time, its rules), and existing bookings keep the discount they were given.
 */
export async function updateSeries(userId: string, seriesId: string, raw: Record<string, unknown>, now = new Date()) {
  const series = await prisma.scrimSeries.findUnique({ where: { id: seriesId } });
  if (!series) return { error: "not_found" as const };
  const organizer = await prisma.organizerProfile.findUnique({ where: { id: series.organizerId }, include: { user: { select: { kycStatus: true } } } });
  if (!organizer || organizer.userId !== userId) return { error: "forbidden" as const };
  if (series.status === "ended") return { error: "invalid_status" as const, message: "This series has ended." };

  const existing: Record<string, unknown> = {
    name: series.name, description: series.description, bannerUrl: series.bannerUrl, gameId: series.gameId, mode: series.mode,
    maxTeamSize: series.maxTeamSize, maxTeams: series.maxTeams, playersPerRoom: series.playersPerRoom, entryType: series.entryType,
    entryFeeAmount: series.entryFeeAmount ? Number(series.entryFeeAmount.toString()) : undefined, entryFeeCurrency: series.entryFeeCurrency,
    paymentInstructions: series.paymentInstructions, rulesText: series.rulesText, country: series.country, timezone: series.timezone,
    daysOfWeek: series.daysOfWeek, slotTimes: series.slotTimes, startDate: toDateStr(series.startDate),
    endDate: series.endDate ? toDateStr(series.endDate) : null, skipDates: series.skipDates, discountTiers: series.discountTiers ?? [],
    prizePoolAmount: series.prizePoolAmount ? Number(series.prizePoolAmount.toString()) : undefined, prizePoolCurrency: series.prizePoolCurrency,
    prizeTiers: series.prizeTiers ?? [], rules: Array.isArray(series.rules) ? series.rules : undefined,
  };
  const merged = { ...existing };
  for (const k of EDITABLE) if (k in raw) merged[k] = raw[k];

  const { limits } = await resolvePlan("organizer", organizer);
  const others = await prisma.scrimSeries.count({ where: { organizerId: organizer.id, status: { not: "ended" }, id: { not: seriesId } } });
  const v = validateSeries(merged, limits, others, now, { editing: true });
  if (!v.ok) return { error: "validation_error" as const, message: v.message };
  const d = v.value;

  const trust = await checkOrganizerTrust({
    organizerId: organizer.id, entryType: d.entryType,
    entryFee: d.entryFeeAmount && d.entryFeeCurrency ? { amount: d.entryFeeAmount, currency: d.entryFeeCurrency } : null,
    prizePool: d.prizePoolAmount && d.prizePoolCurrency ? { amount: d.prizePoolAmount, currency: d.prizePoolCurrency } : null, maxTeams: d.maxTeams,
  });
  if (!trust.ok) return { error: "trust_limit" as const, message: trust.message };

  const updated = await prisma.scrimSeries.update({
    where: { id: seriesId },
    data: {
      name: d.name, description: d.description, bannerUrl: d.bannerUrl, maxTeams: d.maxTeams, playersPerRoom: d.playersPerRoom,
      entryFeeAmount: d.entryFeeAmount, entryFeeCurrency: d.entryFeeCurrency, paymentInstructions: d.paymentInstructions,
      rulesText: d.rulesText, country: d.country, timezone: d.timezone, daysOfWeek: d.daysOfWeek, slotTimes: d.slotTimes,
      endDate: d.endDate ? asDate(d.endDate) : null, skipDates: d.skipDates,
      discountTiers: d.discountTiers.length > 0 ? d.discountTiers : Prisma.DbNull,
      prizePoolAmount: d.prizePoolAmount, prizePoolCurrency: d.prizePoolCurrency,
      prizeTiers: d.prizeTiers.length > 0 ? (d.prizeTiers as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      rules: d.rules.length > 0 ? d.rules.map((r) => ({ title: r.title, description: r.description, action: r.action, penaltyPoints: r.penaltyPoints, suggestedRuleId: r.suggestedRuleId })) : Prisma.DbNull,
    },
  });

  // Future sessions: those nobody joined follow the new settings or go if they're off the new schedule.
  const sched = scheduleOf(updated);
  const today = dateInZone(now, updated.timezone);
  const desired = new Set(occurrences(sched, today, addDays(today, SERIES_HORIZON_DAYS + 2)).map((o) => o.startAt.getTime()));
  const rules = effectiveRules(updated);
  const rulesChanged = JSON.stringify(effectiveRules(series)) !== JSON.stringify(rules);
  const prize = prizeOf(updated);
  const prizeChanged = JSON.stringify(prizeOf(series)) !== JSON.stringify(prize);

  const upcoming = await prisma.tournament.findMany({
    where: { seriesId, startAt: { gt: now }, status: { in: [...OPEN_STATUSES] } },
    select: { id: true, startAt: true, _count: { select: { registrations: true } } },
  });
  const activeIds = new Set((await prisma.registration.findMany({
    where: { tournamentId: { in: upcoming.map((t) => t.id) }, status: { in: [...ACTIVE_REG] } }, select: { tournamentId: true },
  })).map((r) => r.tournamentId));

  let updatedSessions = 0, removedSessions = 0, keptWithPlayers = 0;
  for (const t of upcoming) {
    const startAt = t.startAt!;
    if (activeIds.has(t.id)) { keptWithPlayers++; continue; } // players signed up for these terms: leave it alone
    if (!desired.has(startAt.getTime())) {
      removedSessions++;
      if (t._count.registrations === 0) {
        await prisma.tournamentRule.deleteMany({ where: { tournamentId: t.id } });
        await prisma.tournament.delete({ where: { id: t.id } }).catch(() => prisma.tournament.update({ where: { id: t.id }, data: { status: "cancelled" } }));
      } else {
        await prisma.tournament.update({ where: { id: t.id }, data: { status: "cancelled" } });
      }
      continue;
    }
    await prisma.tournament.update({
      where: { id: t.id },
      data: {
        name: sessionName(updated, dateInZone(startAt, updated.timezone), clockIn(startAt, updated.timezone), updated.slotTimes.length),
        description: updated.description, bannerUrl: updated.bannerUrl, maxTeams: updated.maxTeams, playersPerRoom: updated.playersPerRoom,
        entryFeeAmount: updated.entryFeeAmount, entryFeeCurrency: updated.entryFeeCurrency, paymentInstructions: updated.paymentInstructions,
        country: updated.country,
        ...(prizeChanged ? { prizePoolAmount: prize.pool, prizePoolCurrency: prize.currency } : {}),
      },
    });
    if (prizeChanged) await prisma.$transaction(replacePrizeTiers(t.id, prize.tiers));
    if (rulesChanged) {
      await prisma.tournamentRule.deleteMany({ where: { tournamentId: t.id } });
      if (rules.ok && rules.value.length) {
        const prepared = await prepareRulesForCreate(rules.value);
        await prisma.tournamentRule.createMany({ data: prepared.map((r) => ({ ...r, tournamentId: t.id })) });
      }
    }
    updatedSessions++;
  }

  const generated = updated.status === "active" ? await generateSessions(seriesId, now) : { created: 0, error: null };
  return { data: { updatedSessions, removedSessions, keptWithPlayers, created: generated.created, warning: generated.error } };
}

// ------------------------------------------------------------
// Pause, resume, end
// ------------------------------------------------------------
export async function setSeriesStatus(userId: string, seriesId: string, action: "pause" | "resume" | "end", now = new Date()) {
  const series = await prisma.scrimSeries.findUnique({ where: { id: seriesId }, include: { organizer: { select: { userId: true } } } });
  if (!series) return { error: "not_found" as const };
  if (series.organizer.userId !== userId) return { error: "forbidden" as const };
  if (series.status === "ended") return { error: "invalid_status" as const, message: "This series has already ended." };

  if (action === "pause") {
    if (series.status !== "active") return { error: "invalid_status" as const, message: "This series is already paused." };
    await prisma.scrimSeries.update({ where: { id: seriesId }, data: { status: "paused" } });
    return { data: { status: "paused" as const } };
  }
  if (action === "resume") {
    if (series.status !== "paused") return { error: "invalid_status" as const, message: "This series is not paused." };
    await prisma.scrimSeries.update({ where: { id: seriesId }, data: { status: "active" } });
    await generateSessions(seriesId, now);
    return { data: { status: "active" as const } };
  }
  // end: no more sessions, and upcoming ones nobody joined are cancelled. Ones with players stay
  // until the organizer cancels each (that is where refunds are handled).
  await prisma.scrimSeries.update({ where: { id: seriesId }, data: { status: "ended" } });
  const upcoming = await prisma.tournament.findMany({
    where: { seriesId, startAt: { gt: now }, status: { in: ["published", "registration_open"] } },
    select: { id: true, _count: { select: { registrations: { where: { status: { in: ["pending", "approved"] } } } } } },
  });
  const empty = upcoming.filter((t) => t._count.registrations === 0).map((t) => t.id);
  if (empty.length) await prisma.tournament.updateMany({ where: { id: { in: empty } }, data: { status: "cancelled" } });
  return { data: { status: "ended" as const, cancelledEmpty: empty.length, withPlayers: upcoming.length - empty.length } };
}

// ------------------------------------------------------------
// Reading
// ------------------------------------------------------------
const OPEN = ["published", "registration_open"] as const;

export async function getSeriesPublic(slug: string, now = new Date()) {
  const series = await prisma.scrimSeries.findUnique({
    where: { slug },
    include: { game: { select: { name: true } }, organizer: { select: { id: true, orgName: true } } },
  });
  if (!series) return null;
  const sessions = await prisma.tournament.findMany({
    where: { seriesId: series.id, status: { notIn: ["draft", "cancelled"] }, startAt: { gte: new Date(now.getTime() - 3 * 3600000) } },
    orderBy: { startAt: "asc" },
    take: 60,
    select: {
      id: true, slug: true, name: true, startAt: true, status: true, maxTeams: true, entryType: true,
      _count: { select: { registrations: { where: { status: { in: ["pending", "approved"] } } } } },
    },
  });
  return {
    series: {
      ...series, entryFeeAmount: series.entryFeeAmount ? Number(series.entryFeeAmount.toString()) : null, schedule: describeSchedule(series),
      prizePoolAmount: series.prizePoolAmount ? Number(series.prizePoolAmount.toString()) : null,
      prizeSplit: prizeOf(series).tiers, ruleList: (() => { const r = effectiveRules(series); return r.ok ? r.value : []; })(),
    },
    sessions: sessions.map((s) => ({
      id: s.id, slug: s.slug, name: s.name, startAt: s.startAt as Date, status: s.status,
      taken: s._count.registrations, capacity: s.maxTeams, full: s._count.registrations >= s.maxTeams,
      open: (OPEN as readonly string[]).includes(s.status),
    })),
  };
}

/** The session the evergreen link opens: the soonest one still taking sign-ups, else the soonest upcoming. */
export async function nextOpenSessionSlug(slug: string, now = new Date()) {
  const data = await getSeriesPublic(slug, now);
  if (!data) return null;
  const upcoming = data.sessions.filter((s) => s.startAt > now);
  return (upcoming.find((s) => s.open && !s.full) ?? upcoming[0])?.slug ?? null;
}

/** Just enough to link a session back to its series page. */
export async function getSeriesBrief(seriesId: string | null | undefined) {
  if (!seriesId) return null;
  return prisma.scrimSeries.findUnique({ where: { id: seriesId }, select: { slug: true, name: true } });
}

export async function listMySeries(userId: string) {
  const rows = await prisma.scrimSeries.findMany({
    where: { organizer: { userId } }, orderBy: { createdAt: "desc" },
    include: { game: { select: { name: true } }, _count: { select: { sessions: true } } },
  });
  return rows.map((s) => ({ ...s, entryFeeAmount: s.entryFeeAmount ? Number(s.entryFeeAmount.toString()) : null, schedule: describeSchedule(s) }));
}

export { nextSessionIdsBySeries } from "@/lib/services/series-browse";


// ------------------------------------------------------------
// Admin
// ------------------------------------------------------------
export async function listSeriesForAdmin(status?: string | string[] | null, now = new Date()) {
  const rows = await prisma.scrimSeries.findMany({
    where: status?.length ? { status: { in: (Array.isArray(status) ? status : [status]).filter((s): s is "active" | "paused" | "ended" => ["active", "paused", "ended"].includes(s)) } } : {},
    orderBy: { createdAt: "desc" }, take: 200,
    include: { organizer: { select: { orgName: true } }, game: { select: { name: true } }, _count: { select: { sessions: true } } },
  });
  const ids = rows.map((r) => r.id);
  const [bookings, upcoming] = await Promise.all([
    prisma.seriesBooking.groupBy({ by: ["seriesId", "status"], where: { seriesId: { in: ids } }, _count: { _all: true }, _sum: { totalAmount: true } }),
    prisma.tournament.groupBy({ by: ["seriesId"], where: { seriesId: { in: ids }, startAt: { gt: now }, status: { in: [...OPEN_STATUSES] } }, _count: { _all: true } }),
  ]);
  return rows.map((r) => {
    const b = (st: string) => bookings.find((x) => x.seriesId === r.id && x.status === st);
    return {
      id: r.id, slug: r.slug, name: r.name, status: r.status, organizer: r.organizer.orgName, game: r.game.name, mode: r.mode,
      schedule: describeSchedule(r), timezone: r.timezone, entryType: r.entryType,
      fee: r.entryFeeAmount ? Number(r.entryFeeAmount.toString()) : null, currency: r.entryFeeCurrency,
      sessions: r._count.sessions, upcoming: upcoming.find((u) => u.seriesId === r.id)?._count._all ?? 0,
      pendingBookings: b("pending")?._count._all ?? 0, approvedBookings: b("approved")?._count._all ?? 0,
      pendingAmount: Number(b("pending")?._sum.totalAmount?.toString() ?? 0), approvedAmount: Number(b("approved")?._sum.totalAmount?.toString() ?? 0),
      lastError: r.lastError, createdAt: r.createdAt,
    };
  });
}

export async function listBookingsForAdmin(seriesId: string) {
  const rows = await prisma.seriesBooking.findMany({ where: { seriesId }, orderBy: { createdAt: "desc" }, take: 100 });
  const users = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, displayName: true, email: true } });
  const by = new Map(users.map((u) => [u.id, u]));
  return rows.map((b) => ({
    id: b.id, status: b.status, sessionCount: b.sessionCount, discountPercent: b.discountPercent, currency: b.currency, reference: b.paymentReference,
    total: b.totalAmount ? Number(b.totalAmount.toString()) : 0, createdAt: b.createdAt, payer: by.get(b.userId)?.displayName ?? "Player", payerEmail: by.get(b.userId)?.email ?? null,
  }));
}

/** An admin pauses, resumes or ends any series (for example after a complaint). The organizer is told. */
export async function adminSetSeriesStatus(adminId: string, seriesId: string, action: "pause" | "resume" | "end", note?: unknown) {
  const series = await prisma.scrimSeries.findUnique({ where: { id: seriesId }, include: { organizer: { select: { userId: true } } } });
  if (!series) return { error: "not_found" as const };
  const r = await setSeriesStatus(series.organizer.userId, seriesId, action);
  if ("error" in r) return r;
  const why = typeof note === "string" && note.trim() ? note.trim().slice(0, 500) : null;
  await prisma.adminActionLog.create({ data: { adminId, action: `series_${action}`, targetType: "ScrimSeries", targetId: seriesId, notes: why ?? undefined } });
  const verb = action === "pause" ? "paused" : action === "resume" ? "resumed" : "ended";
  await notify(series.organizer.userId, {
    type: "series", title: `Your series "${series.name}" was ${verb} by an admin`, body: why ?? "Contact support if you have questions.", href: "/organizer/dashboard/scrims",
  }).catch(() => undefined);
  return r;
}
