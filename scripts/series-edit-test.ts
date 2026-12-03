// Editing a recurring series (what changes, what is protected), and the admin view of series and bookings.
// Needs a Postgres with all migrations applied (see phase8-1-test.ts).
import { prisma } from "../lib/prisma";
import { createSeries, generateSessions, updateSeries, setSeriesStatus, listSeriesForAdmin, listBookingsForAdmin, adminSetSeriesStatus } from "../lib/services/scrim-series";
import { createBooking, approveBooking } from "../lib/services/series-booking";
import { dateInZone } from "../lib/scrim-series-rules";
import { hasAccess, ROLE_TEMPLATES, STAFF_PERMISSION_KEYS } from "../lib/staff-permissions";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };
const code = (r: unknown) => (r && typeof r === "object" && "error" in r ? (r as { error: string }).error : null);
const PROOF = "https://proofs.example/receipt.png";
const TZ = "Asia/Karachi";
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const today = dateInZone(new Date(), TZ);

async function main() {
  await prisma.user.createMany({ data: ["orgU", "other", "p1", "adm"].map((u) => ({ id: u, email: `${u}@x.com`, displayName: u, kycStatus: "approved" as const, isAdmin: u === "adm" })) });
  const org = await prisma.organizerProfile.create({ data: { userId: "orgU", orgName: "Night Org", planCode: "organizer_pro", createdAt: new Date(Date.now() - 400 * 86400000) } });
  await prisma.organizerProfile.create({ data: { userId: "other", orgName: "Other Org", planCode: "organizer_pro" } });
  await prisma.playerProfile.create({ data: { userId: "p1", firstName: "p1", lastName: "P", birthDate: new Date("2000-01-01"), planCode: "player_basic" } });
  const game = await prisma.game.create({ data: { name: "Game A", isApproved: true } });
  const base = { gameId: game.id, mode: "solo", maxTeamSize: 1, maxTeams: 10, timezone: TZ, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], slotTimes: ["20:00"], startDate: today, endDate: addDays(today, 40), entryType: "paid", entryFeeAmount: 5, entryFeeCurrency: "USD", paymentInstructions: "Send to Easypaisa 0300-0000000" };
  const made = await createSeries("orgU", { ...base, name: "Night Scrims" });
  const sid = (made as { data: { id: string } }).data.id;
  const slug = (await prisma.scrimSeries.findUniqueOrThrow({ where: { id: sid } })).slug;
  const sessions = () => prisma.tournament.findMany({ where: { seriesId: sid, status: { not: "cancelled" }, startAt: { gt: new Date() } }, orderBy: { startAt: "asc" } });
  const S = await sessions();
  ok("setup: a running paid series with upcoming sessions", !code(made) && S.length >= 13);

  // two sessions get booked (players inside: these must be protected)
  const b = await createBooking("p1", slug, { sessionIds: [S[0].id, S[1].id], paymentProofUrl: PROOF, paymentReference: "TXN-1001" });
  await approveBooking("orgU", (b as { data: { bookingId: string } }).data.bookingId);
  ok("setup: two sessions have a confirmed booking", !code(b));

  // ---- who and what ----
  ok("edit: unknown series, someone else's series", code(await updateSeries("orgU", "nope", { name: "x" })) === "not_found" && code(await updateSeries("other", sid, { name: "Hijack" })) === "forbidden");
  ok("edit: bad input is refused with a message and changes nothing", code(await updateSeries("orgU", sid, { name: "ab" })) === "validation_error" && code(await updateSeries("orgU", sid, { daysOfWeek: [] })) === "validation_error" && code(await updateSeries("orgU", sid, { slotTimes: ["25:00"] })) === "validation_error" && (await prisma.scrimSeries.findUniqueOrThrow({ where: { id: sid } })).name === "Night Scrims");
  ok("edit: plan limits still apply (no non-stop on this plan, no 5 sessions a day)", code(await updateSeries("orgU", sid, { endDate: null })) === "validation_error" && code(await updateSeries("orgU", sid, { slotTimes: ["10:00", "12:00", "14:00", "16:00", "18:00"] })) === "validation_error");
  ok("edit: discounts follow the same rules as when creating", code(await updateSeries("orgU", sid, { discountTiers: [{ minSessions: 5, percentOff: 99 }] })) === "validation_error");
  await updateSeries("orgU", sid, { gameId: "other", mode: "squad", entryType: "free", startDate: addDays(today, 3), maxTeamSize: 4 });
  const fixed = await prisma.scrimSeries.findUniqueOrThrow({ where: { id: sid } });
  ok("edit: the game, mode, team size, free-or-paid and start date cannot be changed", fixed.gameId === game.id && fixed.mode === "solo" && fixed.entryType === "paid" && fixed.maxTeamSize === 1 && fixed.startDate.toISOString().slice(0, 10) === today);

  ok("edit: the new-organizer price limit still applies when editing (a $6 entry is refused)", code(await updateSeries("orgU", sid, { entryFeeAmount: 6 })) === "trust_limit" && Number((await prisma.scrimSeries.findUniqueOrThrow({ where: { id: sid } })).entryFeeAmount!.toString()) === 5);

  // ---- a real edit: unbooked sessions follow, booked ones are protected ----
  const r = await updateSeries("orgU", sid, { name: "Late Scrims", description: "New description", maxTeams: 12, entryFeeAmount: 4, paymentInstructions: "Pay to JazzCash 0301-1111111", rulesText: "No emulators\nNo teaming", discountTiers: [{ minSessions: 3, percentOff: 10 }] });
  const d = (r as { data: { updatedSessions: number; keptWithPlayers: number; removedSessions: number; created: number } }).data;
  const after = await prisma.tournament.findMany({ where: { seriesId: sid, startAt: { gt: new Date() }, status: { not: "cancelled" } }, orderBy: { startAt: "asc" } });
  const free = after.filter((t) => t.id !== S[0].id && t.id !== S[1].id);
  ok("edit: reports what it did", !code(r) && d.updatedSessions === free.length && d.keptWithPlayers === 2 && d.removedSessions === 0 && d.created === 0);
  ok("edit: the series itself is updated", await prisma.scrimSeries.findUniqueOrThrow({ where: { id: sid } }).then((x) => x.name === "Late Scrims" && x.maxTeams === 12 && Number(x.entryFeeAmount!.toString()) === 4 && Array.isArray(x.discountTiers)));
  ok("edit: sessions nobody joined take the new price, capacity, text and name", free.every((t) => Number(t.entryFeeAmount!.toString()) === 4 && t.maxTeams === 12 && t.description === "New description" && t.paymentInstructions === "Pay to JazzCash 0301-1111111" && t.name.startsWith("Late Scrims · ")));
  const booked = after.filter((t) => t.id === S[0].id || t.id === S[1].id);
  ok("edit: sessions that have players keep their original price, capacity, text and name", booked.length === 2 && booked.every((t) => Number(t.entryFeeAmount!.toString()) === 5 && t.maxTeams === 10 && t.name.startsWith("Night Scrims · ")));
  ok("edit: new rules reach the open sessions only", (await prisma.tournamentRule.count({ where: { tournamentId: free[0].id } })) === 2 && (await prisma.tournamentRule.count({ where: { tournamentId: S[0].id } })) === 0);
  ok("edit: the existing booking keeps exactly what was paid", await prisma.registration.findMany({ where: { tournamentId: { in: [S[0].id, S[1].id] } } }).then((rs) => rs.length === 2 && rs.every((x) => Number(x.paidAmount!.toString()) === 5)));
  const nb = await createBooking("p1", slug, { sessionIds: [free[0].id, free[1].id, free[2].id], paymentProofUrl: PROOF, paymentReference: "TXN-2002" });
  ok("edit: a new booking uses the new price (4) and the new discount (3 sessions: 10% off = 10.80)", (nb as { data: { total: number; discountPercent: number } }).data.total === 10.8 && (nb as { data: { discountPercent: number } }).data.discountPercent === 10);

  // ---- the schedule ----
  const before = await sessions();
  const sch = await updateSeries("orgU", sid, { slotTimes: ["21:00"] });
  const sd = (sch as { data: { removedSessions: number; created: number; keptWithPlayers: number } }).data;
  const now21 = await sessions();
  ok("schedule: a new start time replaces the sessions nobody joined and makes the new ones", !code(sch) && sd.removedSessions > 5 && sd.created > 5 && sd.keptWithPlayers >= 5);
  ok("schedule: sessions with players stay at their original time", now21.filter((t) => t.startAt!.toISOString().slice(11, 16) === "15:00").every((t) => [S[0].id, S[1].id, free[0].id, free[1].id, free[2].id].includes(t.id)) && now21.filter((t) => t.startAt!.toISOString().slice(11, 16) === "16:00").length >= 5);
  ok("schedule: no day has two sessions at the same moment, numbers stay unique", new Set(now21.map((t) => t.startAt!.getTime())).size === now21.length && new Set((await prisma.tournament.findMany({ where: { seriesId: sid }, select: { sessionNo: true } })).map((t) => t.sessionNo)).size === (await prisma.tournament.count({ where: { seriesId: sid } })));
  ok("schedule: the booked sessions stay and the new times are added beside them (nothing lost)", now21.length >= before.length && now21.length <= before.length + 6);
  ok("schedule: running the generator again changes nothing", (await generateSessions(sid)).created === 0);

  const wk = await updateSeries("orgU", sid, { daysOfWeek: [1, 2, 3, 4, 5] });
  const weekendLeft = (await sessions()).filter((t) => [0, 6].includes(new Date(`${dateInZone(t.startAt!, TZ)}T00:00:00Z`).getUTCDay()) && ![S[0].id, S[1].id, free[0].id, free[1].id, free[2].id].includes(t.id));
  ok("schedule: weekdays only removes the empty weekend sessions", !code(wk) && weekendLeft.length === 0 && (wk as { data: { removedSessions: number } }).data.removedSessions > 0);

  const target = (await sessions()).find((t) => ![S[0].id, S[1].id, free[0].id, free[1].id, free[2].id].includes(t.id))!;
  const skipDate = dateInZone(target.startAt!, TZ);
  await updateSeries("orgU", sid, { skipDates: [skipDate] });
  ok("schedule: skipping a date removes its empty session", !(await sessions()).some((t) => t.id === target.id));
  await updateSeries("orgU", sid, { skipDates: [] });
  ok("schedule: un-skipping brings it back", (await sessions()).some((t) => dateInZone(t.startAt!, TZ) === skipDate));

  const end = await updateSeries("orgU", sid, { endDate: addDays(today, 5) });
  const lastEmpty = (await sessions()).filter((t) => dateInZone(t.startAt!, TZ) > addDays(today, 5) && ![S[0].id, S[1].id, free[0].id, free[1].id, free[2].id].includes(t.id));
  ok("schedule: an earlier end date removes the later empty sessions", !code(end) && lastEmpty.length === 0);

  // ---- paused and ended ----
  await setSeriesStatus("orgU", sid, "pause");
  const pe = await updateSeries("orgU", sid, { endDate: addDays(today, 30), maxTeams: 14 });
  ok("paused: edits are saved but no new sessions are made", !code(pe) && (pe as { data: { created: number } }).data.created === 0 && (await prisma.scrimSeries.findUniqueOrThrow({ where: { id: sid } })).maxTeams === 14);
  await setSeriesStatus("orgU", sid, "resume");
  ok("paused: resuming makes the sessions the new schedule needs", (await sessions()).length > now21.length - 20);
  await setSeriesStatus("orgU", sid, "end");
  ok("ended: a series that has ended can't be edited", code(await updateSeries("orgU", sid, { name: "Zombie" })) === "invalid_status");

  // ---- the admin view ----
  const s2 = await createSeries("orgU", { ...base, name: "Second Series", entryType: "free" });
  const s2id = (s2 as { data: { id: string } }).data.id;
  const all = await listSeriesForAdmin();
  const row = all.find((x) => x.id === sid)!;
  ok("admin: lists every series with organizer, game, schedule, counts and money", all.length === 2 && row.organizer === "Night Org" && row.game === "Game A" && row.pendingBookings === 1 && row.approvedBookings === 1 && row.approvedAmount === 10 && row.pendingAmount === 10.8 && row.schedule.length > 0);
  ok("admin: filter by status", (await listSeriesForAdmin("ended")).length === 1 && (await listSeriesForAdmin("active")).length === 1 && (await listSeriesForAdmin("paused")).length === 0);
  const bk = await listBookingsForAdmin(sid);
  ok("admin: bookings with payer, total, discount and status", bk.length === 2 && bk.some((x) => x.total === 10.8 && x.discountPercent === 10 && x.status === "pending" && x.payer === "p1") && bk.some((x) => x.total === 10 && x.status === "approved"));
  ok("admin: pause by an admin changes the status, is logged, and the organizer is told", !code(await adminSetSeriesStatus("adm", s2id, "pause", "Reported for fake prizes")) && (await prisma.scrimSeries.findUniqueOrThrow({ where: { id: s2id } })).status === "paused" && (await prisma.adminActionLog.count({ where: { action: "series_pause", targetId: s2id } })) === 1 && await prisma.notification.findFirst({ where: { userId: "orgU", title: { contains: "was paused by an admin" } } }).then((n) => !!n && n.body!.includes("fake prizes")));
  ok("admin: resume, then end", !code(await adminSetSeriesStatus("adm", s2id, "resume")) && !code(await adminSetSeriesStatus("adm", s2id, "end")) && (await prisma.scrimSeries.findUniqueOrThrow({ where: { id: s2id } })).status === "ended");
  ok("admin: unknown series, and an ended one can't be changed", code(await adminSetSeriesStatus("adm", "nope", "pause")) === "not_found" && code(await adminSetSeriesStatus("adm", s2id, "resume")) === "invalid_status");
  ok("permission: Scrim series is a staff permission for admins only by default", STAFF_PERMISSION_KEYS.includes("series" as never) && ROLE_TEMPLATES.admin.series === "edit" && !hasAccess({ userId: "s", role: "manager" as const, grants: { users: "view" as const } }, "series"));
  void org;

  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  await prisma.$disconnect();
  process.exit(fails ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
