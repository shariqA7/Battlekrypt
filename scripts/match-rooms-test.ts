// Pure checks for lib/match-rooms.ts (no database). Run: npx tsx scripts/match-rooms-test.ts
import { checkReissue, reissueTimesError } from "../lib/match-rooms";
import { parseCancelInput, parseReissueInput } from "../lib/match-room-input";
import { parsePostponeInput, postponeDelta, shiftedRoomTimes } from "../lib/postpone";
import {
  canDeleteRoom, checkRoomEdit, credentialsServable, dropUnchanged, expiresAt, hasCredentials, matchRoomPhase,
  needsDetails, phaseOf, roomLimitMessage, roomLimitReached, roomVisibleToGroup, secondsUntil, validExpiryMinutes,
  type MatchRoomLike,
} from "../lib/match-rooms";
import { LIMIT_KEYS, parseLimits, validateLimitsInput } from "../lib/plan-limits";
import { describeLimits } from "../lib/plan-copy";
import { LIMIT_LABELS } from "../lib/plan-limit-labels";
import { parseBulkReveal, parseRoomInput } from "../lib/match-room-input";
import { formatCountdown } from "../lib/match-room-countdown";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };
const t = (hhmm: string) => new Date(`2026-12-03T${hhmm}:00Z`);
const room = (o: Partial<MatchRoomLike> = {}): MatchRoomLike => ({
  state: "active", roomId: null, roomPassword: null, revealAt: t("21:15"), expiryMinutes: 15, ...o,
});
const full = { roomId: "12345", roomPassword: "pw" };

// phases around a 21:15 reveal with a 15 minute expiry
ok("no reveal time -> not_scheduled", matchRoomPhase(room({ revealAt: null }), t("21:00")) === "not_scheduled");
ok("21:00 -> countdown", matchRoomPhase(room(full), t("21:00")) === "countdown");
ok("countdown even with nothing set", matchRoomPhase(room(), t("21:00")) === "countdown");
ok("exactly 21:15 with credentials -> live", matchRoomPhase(room(full), t("21:15")) === "live");
ok("21:29 -> still live", matchRoomPhase(room(full), t("21:29")) === "live");
ok("21:30 -> expired", matchRoomPhase(room(full), t("21:30")) === "expired");
ok("21:16 with nothing set -> awaiting", matchRoomPhase(room(), t("21:16")) === "awaiting");
ok("only an ID is not enough -> awaiting", matchRoomPhase(room({ roomId: "1" }), t("21:16")) === "awaiting");
ok("blank password counts as empty", !hasCredentials({ roomId: "1", roomPassword: "  " }));
ok("forfeited wins over the clock", matchRoomPhase(room({ ...full, state: "forfeited" }), t("21:16")) === "forfeited");
ok("expiresAt = reveal + minutes", expiresAt(room())!.toISOString() === t("21:30").toISOString());

// the server only serves credentials while live
ok("servable while live", credentialsServable(room(full), t("21:20")));
ok("not servable early", !credentialsServable(room(full), t("21:14")));
ok("not servable after expiry", !credentialsServable(room(full), t("21:30")));
ok("not servable when forfeited", !credentialsServable(room({ ...full, state: "forfeited" }), t("21:20")));

// countdown maths
ok("15:00 before", secondsUntil(t("21:15"), t("21:00")) === 900);
ok("never negative", secondsUntil(t("21:15"), t("22:00")) === 0);

// expiry bounds
ok("expiry 5..30 ok", validExpiryMinutes(5) && validExpiryMinutes(30) && validExpiryMinutes(15));
ok("expiry 4 / 31 / 1.5 rejected", !validExpiryMinutes(4) && !validExpiryMinutes(31) && !validExpiryMinutes(1.5));

// reveal-time rule: only later, only while ID or password is empty
ok("move later while empty -> allowed", checkRoomEdit(room(), { revealAt: t("21:45") }, t("20:00")) === null);
ok("move earlier -> reveal_not_later", checkRoomEdit(room(), { revealAt: t("21:00") }, t("20:00")) === "reveal_not_later");
ok("same time -> reveal_not_later", checkRoomEdit(room(), { revealAt: t("21:15") }, t("20:00")) === "reveal_not_later");
ok("into the past -> reveal_in_past", checkRoomEdit(room({ revealAt: null }), { revealAt: t("19:00") }, t("20:00")) === "reveal_in_past");
ok("first time set from null -> allowed", checkRoomEdit(room({ revealAt: null }), { revealAt: t("21:15") }, t("20:00")) === null);
ok("only ID set (password empty) -> still movable", checkRoomEdit(room({ roomId: "1" }), { revealAt: t("21:45") }, t("20:00")) === null);
ok("both set -> reveal_locked", checkRoomEdit(room(full), { revealAt: t("21:45") }, t("20:00")) === "reveal_locked");
ok("revealed -> reveal_locked", checkRoomEdit(room(full), { revealAt: t("22:45") }, t("21:20")) === "reveal_locked");

// credentials: typo fixes before reveal; after reveal only Reissue
ok("fix a typo before reveal", checkRoomEdit(room(full), { roomPassword: "new" }, t("21:00")) === null);
ok("after reveal -> credentials_locked", checkRoomEdit(room(full), { roomPassword: "new" }, t("21:20")) === "credentials_locked");
ok("after expiry -> credentials_locked", checkRoomEdit(room(full), { roomId: "9" }, t("22:00")) === "credentials_locked");

// the missed-deadline path: reveal passed with nothing set
ok("add credentials alone after the reveal time -> must pick a new time",
  checkRoomEdit(room(), { ...full }, t("21:20")) === "reveal_required_to_set_credentials");
ok("add credentials WITH a later reveal time -> allowed",
  checkRoomEdit(room(), { ...full, revealAt: t("21:50") }, t("21:20")) === null);
ok("a new reveal time that is still in the past -> rejected",
  checkRoomEdit(room(), { ...full, revealAt: t("21:10") }, t("21:20")) === "reveal_in_past");

// closed rooms and bad expiry
ok("forfeited room can't be edited", checkRoomEdit(room({ state: "forfeited" }), { revealAt: t("22:00") }, t("20:00")) === "room_closed");
ok("bad expiry rejected", checkRoomEdit(room(), { expiryMinutes: 60 }, t("20:00")) === "bad_expiry");
ok("good expiry accepted", checkRoomEdit(room(), { expiryMinutes: 10 }, t("20:00")) === null);

// the player's screen derives the phase from plain facts: same answers as the server
ok("phaseOf: countdown", phaseOf("active", true, t("21:15"), t("21:30"), t("21:00")) === "countdown");
ok("phaseOf: awaiting when nothing set", phaseOf("active", false, t("21:15"), t("21:30"), t("21:16")) === "awaiting");
ok("phaseOf: live at the reveal second", phaseOf("active", true, t("21:15"), t("21:30"), t("21:15")) === "live");
ok("phaseOf: expired at the expiry second", phaseOf("active", true, t("21:15"), t("21:30"), t("21:30")) === "expired");
ok("phaseOf: forfeited beats everything", phaseOf("forfeited", true, t("21:15"), t("21:30"), t("21:20")) === "forfeited");

// a team only sees its own group's rooms (plus rooms with no group)
ok("same group sees the room", roomVisibleToGroup("A", "A"));
ok("other group does not", !roomVisibleToGroup("A", "B"));
ok("ungrouped room is for everyone", roomVisibleToGroup(null, "B") && roomVisibleToGroup(null, null));
ok("no group yet can't see a grouped room", !roomVisibleToGroup("A", null));

// countdown text: 15:00, 14:59 ... 00:00
ok("900s -> 15:00", formatCountdown(900) === "15:00");
ok("899s -> 14:59", formatCountdown(899) === "14:59");
ok("7s -> 00:07", formatCountdown(7) === "00:07");
ok("0 and negatives -> 00:00", formatCountdown(0) === "00:00" && formatCountdown(-5) === "00:00");
ok("3900s -> 1:05:00", formatCountdown(3900) === "1:05:00");

// start time and map: editable until the room opens, and the reveal can't come after the start
const timed = (o: Partial<MatchRoomLike> = {}) => room({ startAt: t("21:30"), ...o });
ok("move the start before opening -> allowed", checkRoomEdit(timed(full), { startAt: t("22:00") }, t("20:00")) === null);
ok("move the start of an open room -> start_locked", checkRoomEdit(timed(full), { startAt: t("23:00") }, t("21:20")) === "start_locked");
ok("change the map before opening -> allowed", checkRoomEdit(timed(), { mapChanged: true }, t("20:00")) === null);
ok("change the map of an open room -> map_locked", checkRoomEdit(timed(full), { mapChanged: true }, t("21:20")) === "map_locked");
ok("reveal after the start -> reveal_after_start", checkRoomEdit(timed(), { revealAt: t("21:45") }, t("20:00")) === "reveal_after_start");
ok("reveal exactly at the start is allowed", checkRoomEdit(timed(), { revealAt: t("21:30") }, t("20:00")) === null);
ok("moving the start later makes room for a later reveal",
  checkRoomEdit(timed(), { revealAt: t("21:45"), startAt: t("22:00") }, t("20:00")) === null);
ok("moving the start earlier than the reveal -> reveal_after_start",
  checkRoomEdit(timed(), { startAt: t("21:00") }, t("20:00")) === "reveal_after_start");
ok("missed deadline: new reveal + new start + details in one save",
  checkRoomEdit(timed(), { ...full, revealAt: t("22:00"), startAt: t("22:15") }, t("21:40")) === null);

// saving an untouched form must change nothing (a locked field that wasn't edited can't trip its lock)
const opened = timed(full);
const same = dropUnchanged(opened, { roomId: "12345", roomPassword: "pw", revealAt: t("21:15"), startAt: t("21:30"), expiryMinutes: 15 });
ok("unchanged fields are dropped", Object.keys(same).length === 0);
ok("an untouched save on an open room passes", checkRoomEdit(opened, same, t("21:20")) === null);
ok("a changed field survives", dropUnchanged(opened, { roomPassword: "new", roomId: "12345" }).roomPassword === "new");
ok("clearing a field counts as a change", "roomId" in dropUnchanged(opened, { roomId: null }));

// removing a room, and the "still owes details" list
ok("delete before opening", canDeleteRoom(room(full), t("21:00")));
ok("delete while waiting on the organizer", canDeleteRoom(room(), t("21:20")));
ok("can't delete an open room", !canDeleteRoom(room(full), t("21:20")));
ok("can't delete an expired room", !canDeleteRoom(room(full), t("22:00")));
ok("needs details: nothing set, before the reveal", needsDetails(room(), t("21:00")));
ok("needs details: overdue", needsDetails(room(), t("21:20")));
ok("needs details: no once both are set", !needsDetails(room(full), t("21:00")));
ok("needs details: no for a forfeited room", !needsDetails(room({ state: "forfeited" }), t("21:00")));

// the room form's input
const good = { startAt: "2026-12-05T20:00:00.000Z", name: " Room  1 ", roomId: "123", roomPassword: "pw", expiryMinutes: 10 };
const parsed = parseRoomInput(good, "create");
ok("a good create request parses", parsed.ok && parsed.data.name === "Room 1" && parsed.data.expiryMinutes === 10);
ok("create needs a start time", !parseRoomInput({ name: "x" }, "create").ok);
ok("update takes only what was sent", (() => { const p = parseRoomInput({ name: "New" }, "update"); return p.ok && Object.keys(p.data).join() === "name"; })());
ok("a bad start date is refused", !parseRoomInput({ startAt: "tomorrow-ish" }, "create").ok);
ok("a listed map and a typed map together are refused", !parseRoomInput({ ...good, mapId: "m1", customMapName: "Other" }, "create").ok);
ok("expiry outside 5..30 is refused", !parseRoomInput({ ...good, expiryMinutes: 45 }, "create").ok);
ok("blank ID becomes null (clears it)", (() => { const p = parseRoomInput({ roomId: "  " }, "update"); return p.ok && p.data.roomId === null; })());
ok("an over-long password is refused", !parseRoomInput({ roomPassword: "x".repeat(61) }, "update").ok);
ok("a null reveal clears it", (() => { const p = parseRoomInput({ revealAt: null }, "update"); return p.ok && p.data.revealAt === null; })());
ok("group and stage only count on create", (() => { const p = parseRoomInput({ groupId: "g1" }, "update"); return p.ok && p.data.groupId === undefined; })());
ok("not an object is refused", !parseRoomInput("nope", "update").ok && !parseRoomInput(null, "update").ok);

const bulkA = parseBulkReveal({ minutesBeforeStart: 15 });
ok("bulk: minutes before start", bulkA.ok && bulkA.minutesBeforeStart === 15 && bulkA.groupId === null);
const bulkB = parseBulkReveal({ revealAt: "2026-12-05T19:45:00.000Z", groupId: "g1" });
ok("bulk: exact time with a group", bulkB.ok && bulkB.revealAt?.toISOString() === "2026-12-05T19:45:00.000Z" && bulkB.groupId === "g1");
ok("bulk: both given is refused", !parseBulkReveal({ minutesBeforeStart: 15, revealAt: "2026-12-05T19:45:00.000Z" }).ok);
ok("bulk: neither given is refused", !parseBulkReveal({}).ok);
ok("bulk: 0 and 721 minutes are refused", !parseBulkReveal({ minutesBeforeStart: 0 }).ok && !parseBulkReveal({ minutesBeforeStart: 721 }).ok);

// plan limit: rooms per group (Free 3, Basic 4, Pro 6, Business unlimited)
ok("limit 3: the 3rd room still fits, the 4th does not", !roomLimitReached(3, 2) && roomLimitReached(3, 3));
ok("limit 6 (Pro): 5 rooms fit, 6 do not", !roomLimitReached(6, 5) && roomLimitReached(6, 6));
ok("unlimited never stops", !roomLimitReached(null, 500));
ok("limit 0 means none", roomLimitReached(0, 0));
ok("a downgrade keeps old rooms: 8 rooms under a limit of 3 just blocks adding", roomLimitReached(3, 8));
ok("message names the limit", roomLimitMessage(4).includes("4 rooms") && roomLimitMessage(1).includes("1 room "));
ok("message for 0", roomLimitMessage(0).includes("doesn't include"));
ok("the key exists and is a 'limit' (empty = unlimited)", LIMIT_KEYS.organizer.maxRoomsPerGroup === "limit");
ok("the admin form has a label for it", LIMIT_LABELS.maxRoomsPerGroup?.kind === "limit");
ok("a free plan row without the key falls back to 3", (parseLimits("organizer", {}, false) as { maxRoomsPerGroup: number | null }).maxRoomsPerGroup === 3);
ok("a paid row without the key falls back to 4, never unlimited", (parseLimits("organizer", {}, true) as { maxRoomsPerGroup: number | null }).maxRoomsPerGroup === 4);
ok("null (unlimited) and 6 are kept as written",
  (parseLimits("organizer", { maxRoomsPerGroup: null }, true) as { maxRoomsPerGroup: number | null }).maxRoomsPerGroup === null &&
  (parseLimits("organizer", { maxRoomsPerGroup: 6 }, true) as { maxRoomsPerGroup: number | null }).maxRoomsPerGroup === 6);
ok("a bad value (-1) falls back to the default", (parseLimits("organizer", { maxRoomsPerGroup: -1 }, false) as { maxRoomsPerGroup: number | null }).maxRoomsPerGroup === 3);
{
  const full = { ...(parseLimits("organizer", {}, true) as unknown as Record<string, number | boolean | null>) };
  ok("the admin edit accepts the new field", validateLimitsInput("organizer", { ...full, maxRoomsPerGroup: 6 }).ok);
  ok("the admin edit accepts empty = unlimited", validateLimitsInput("organizer", { ...full, maxRoomsPerGroup: null }).ok);
  ok("the admin edit rejects 2.5 rooms", !validateLimitsInput("organizer", { ...full, maxRoomsPerGroup: 2.5 }).ok);
  const lines = describeLimits("organizer", { ...full, maxRoomsPerGroup: 6 });
  ok("the plans page lists it", lines.includes("Up to 6 rooms per session"));
  ok("the plans page says unlimited", describeLimits("organizer", { ...full, maxRoomsPerGroup: null }).includes("Unlimited rooms per session"));
}

// reissue: only for a room that had its moment (or was cancelled)
ok("reissue: not for a room that hasn't opened", checkReissue(room(full), t("21:00")) === "reissue_not_needed");
ok("reissue: not when nothing is set and the reveal is still ahead", checkReissue(room(), t("21:00")) === "reissue_not_needed");
ok("reissue: allowed when the reveal passed with nothing set", checkReissue(room(), t("21:20")) === null);
ok("reissue: allowed while the details are live", checkReissue(room(full), t("21:20")) === null);
ok("reissue: allowed once expired", checkReissue(room(full), t("22:00")) === null);
ok("reissue: allowed for a cancelled room", checkReissue(room({ state: "forfeited" }), t("20:00")) === null);
ok("reissue: not for a finished room", checkReissue(room({ state: "completed" }), t("22:00")) === "room_closed");
ok("reissue times: fine", reissueTimesError(t("21:00"), t("22:00"), t("21:45")) === null);
ok("reissue times: start in the past", reissueTimesError(t("21:00"), t("20:00"), t("19:45")) === "start_in_past");
ok("reissue times: reveal in the past", reissueTimesError(t("21:00"), t("22:00"), t("20:50")) === "reveal_in_past");
ok("reissue times: reveal after the start", reissueTimesError(t("21:00"), t("22:00"), t("22:10")) === "reveal_after_start");
const reissueBody = { reason: " Forgot to post  the room ", startAt: "2026-12-03T22:00:00Z", revealAt: "2026-12-03T21:45:00Z", roomId: "777", roomPassword: "pw2", expiryMinutes: 10 };
ok("reissue input parses", (() => { const p = parseReissueInput(reissueBody); return p.ok && p.data.reason === "Forgot to post the room" && p.data.expiryMinutes === 10; })());
ok("reissue needs a reason", !parseReissueInput({ ...reissueBody, reason: "" }).ok && !parseReissueInput({ ...reissueBody, reason: "no" }).ok);
ok("reissue needs both new details", !parseReissueInput({ ...reissueBody, roomPassword: "" }).ok && !parseReissueInput({ ...reissueBody, roomId: undefined }).ok);
ok("reissue needs a reveal time", !parseReissueInput({ ...reissueBody, revealAt: undefined }).ok);
ok("a 301-character reason is refused", !parseReissueInput({ ...reissueBody, reason: "x".repeat(301) }).ok);
ok("cancel needs a reason", !parseCancelInput({}).ok && parseCancelInput({ reason: "Server issues" }).ok);

// postponing: only later, only to a future time, and everything keeps its distance
const old = new Date("2026-12-06T20:00:00Z");
const nowP = new Date("2026-12-06T09:00:00Z");
ok("postpone: later is fine", (() => { const d = postponeDelta(old, new Date("2026-12-07T20:00:00Z"), nowP); return d.ok && d.deltaMs === 86_400_000; })());
ok("postpone: earlier is refused", (() => { const d = postponeDelta(old, new Date("2026-12-06T19:00:00Z"), nowP); return !d.ok && d.error === "not_later"; })());
ok("postpone: the same time is refused", (() => { const d = postponeDelta(old, old, nowP); return !d.ok && d.error === "not_later"; })());
ok("postpone: a time in the past is refused", (() => { const d = postponeDelta(old, new Date("2026-12-06T08:00:00Z"), nowP); return !d.ok && d.error === "in_past"; })());
ok("postpone: over 90 days is refused", (() => { const d = postponeDelta(old, new Date("2027-04-01T20:00:00Z"), nowP); return !d.ok && d.error === "too_far"; })());
const shifted = shiftedRoomTimes({ startAt: new Date("2026-12-06T20:00:00Z"), revealAt: new Date("2026-12-06T19:45:00Z") }, 86_400_000, nowP);
ok("rooms move by the same amount", shifted.startAt.toISOString() === "2026-12-07T20:00:00.000Z" && shifted.revealAt?.toISOString() === "2026-12-07T19:45:00.000Z");
ok("a room with no reveal time stays without one", shiftedRoomTimes({ startAt: old, revealAt: null }, 3_600_000, nowP).revealAt === null);
ok("a reveal that would land in the past is cleared",
  shiftedRoomTimes({ startAt: new Date("2026-12-06T09:30:00Z"), revealAt: new Date("2026-12-06T09:05:00Z") }, 60_000, new Date("2026-12-06T09:20:00Z")).revealAt === null);
ok("postpone input parses", (() => { const p = parsePostponeInput({ newStartAt: "2026-12-07T20:00:00Z", reason: "Server maintenance", shiftFollowing: true }); return p.ok && p.data.shiftFollowing === true; })());
ok("postpone needs a reason and a date", !parsePostponeInput({ newStartAt: "2026-12-07T20:00:00Z" }).ok && !parsePostponeInput({ reason: "Server maintenance" }).ok);
ok("shifting later sessions is off unless asked", (() => { const p = parsePostponeInput({ newStartAt: "2026-12-07T20:00:00Z", reason: "Server maintenance" }); return p.ok && p.data.shiftFollowing === false; })());

if (fails) { console.log(`\n${fails} FAILED`); process.exit(1); }
console.log("\nAll match-room rule checks passed.");
