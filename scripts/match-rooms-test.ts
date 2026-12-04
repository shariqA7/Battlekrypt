// Pure checks for lib/match-rooms.ts (no database). Run: npx tsx scripts/match-rooms-test.ts
import {
  checkRoomEdit, credentialsServable, expiresAt, hasCredentials, matchRoomPhase, phaseOf, roomVisibleToGroup,
  secondsUntil, validExpiryMinutes, type MatchRoomLike,
} from "../lib/match-rooms";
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

if (fails) { console.log(`\n${fails} FAILED`); process.exit(1); }
console.log("\nAll match-room rule checks passed.");
