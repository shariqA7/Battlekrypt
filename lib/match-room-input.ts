// Reads and checks what the organizer's room form sends (pure: no database). The service then applies
// the rules in lib/match-rooms.ts and the ownership / map lookups.
import { validExpiryMinutes } from "@/lib/match-rooms";

export const ROOM_NAME_MAX = 40;
export const CREDENTIAL_MAX = 60;
export const MAP_NAME_MAX = 60;

export interface RoomInput {
  name?: string | null;
  mapId?: string | null; // an official map
  customMapName?: string | null; // a map that isn't listed, typed in
  startAt?: Date;
  revealAt?: Date | null;
  expiryMinutes?: number;
  roomId?: string | null;
  roomPassword?: string | null;
  groupId?: string | null; // create only
  stageId?: string | null; // create only
}

type Parsed = { ok: true; data: RoomInput } | { ok: false; message: string };
const fail = (message: string): Parsed => ({ ok: false, message });

function optText(v: unknown, max: number): string | null | undefined | "bad" {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string") return "bad";
  const t = v.trim().replace(/\s+/g, " ");
  if (t === "") return null;
  return t.length <= max ? t : "bad";
}

function dateValue(v: unknown): Date | "bad" {
  if (typeof v !== "string") return "bad";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "bad" : d;
}

/** `mode` "create" needs a start time; "update" takes only the fields that were sent. */
export function parseRoomInput(raw: unknown, mode: "create" | "update"): Parsed {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("Send the room details as a JSON object.");
  const b = raw as Record<string, unknown>;
  const data: RoomInput = {};

  const name = optText(b.name, ROOM_NAME_MAX);
  if (name === "bad") return fail(`The room name can be up to ${ROOM_NAME_MAX} characters.`);
  if (name !== undefined) data.name = name;

  const mapId = b.mapId === undefined ? undefined : b.mapId === null || b.mapId === "" ? null : typeof b.mapId === "string" ? b.mapId : "bad";
  if (mapId === "bad") return fail("Pick a map from the list.");
  const custom = optText(b.customMapName, MAP_NAME_MAX);
  if (custom === "bad") return fail(`A map name can be up to ${MAP_NAME_MAX} characters.`);
  if (mapId && custom) return fail("Pick a listed map or type a map name, not both.");
  if (mapId !== undefined) data.mapId = mapId;
  if (custom !== undefined) data.customMapName = custom;

  if (b.startAt !== undefined) {
    const d = dateValue(b.startAt);
    if (d === "bad") return fail("The start time isn't a valid date.");
    data.startAt = d;
  } else if (mode === "create") {
    return fail("Set a start time for the room.");
  }

  if (b.revealAt !== undefined) {
    if (b.revealAt === null || b.revealAt === "") data.revealAt = null;
    else {
      const d = dateValue(b.revealAt);
      if (d === "bad") return fail("The reveal time isn't a valid date.");
      data.revealAt = d;
    }
  }

  if (b.expiryMinutes !== undefined) {
    if (!validExpiryMinutes(b.expiryMinutes)) return fail("The expiry must be a whole number of minutes from 5 to 30.");
    data.expiryMinutes = b.expiryMinutes;
  }

  for (const key of ["roomId", "roomPassword"] as const) {
    const v = optText(b[key], CREDENTIAL_MAX);
    if (v === "bad") return fail(`The room ${key === "roomId" ? "ID" : "password"} can be up to ${CREDENTIAL_MAX} characters.`);
    if (v !== undefined) data[key] = v;
  }

  if (mode === "create") {
    for (const key of ["groupId", "stageId"] as const) {
      const v = b[key];
      if (v !== undefined && v !== null && v !== "" && typeof v !== "string") return fail("That group or stage isn't valid.");
      if (typeof v === "string" && v) data[key] = v;
    }
  }
  return { ok: true, data };
}

/** The bulk "set the reveal time for every room" request: an exact time, or N minutes before each start. */
export type BulkRevealInput =
  | { ok: true; revealAt: Date; minutesBeforeStart?: undefined; groupId: string | null }
  | { ok: true; minutesBeforeStart: number; revealAt?: undefined; groupId: string | null }
  | { ok: false; message: string };

export function parseBulkReveal(raw: unknown): BulkRevealInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, message: "Send the request as a JSON object." };
  const b = raw as Record<string, unknown>;
  const groupId = typeof b.groupId === "string" && b.groupId ? b.groupId : null;
  const hasTime = b.revealAt !== undefined && b.revealAt !== null && b.revealAt !== "";
  const hasMins = b.minutesBeforeStart !== undefined && b.minutesBeforeStart !== null;
  if (hasTime === hasMins) return { ok: false, message: "Choose either an exact reveal time or a number of minutes before each start." };
  if (hasTime) {
    const d = dateValue(b.revealAt);
    return d === "bad" ? { ok: false, message: "The reveal time isn't a valid date." } : { ok: true, revealAt: d, groupId };
  }
  const m = b.minutesBeforeStart;
  if (typeof m !== "number" || !Number.isInteger(m) || m < 1 || m > 720) {
    return { ok: false, message: "Minutes before the start must be a whole number from 1 to 720." };
  }
  return { ok: true, minutesBeforeStart: m, groupId };
}

export const REASON_MIN = 3;
export const REASON_MAX = 300;

/** A reason the organizer must give (reissue, cancel, postpone): 3 to 300 characters. */
export function cleanReason(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  return t.length >= REASON_MIN && t.length <= REASON_MAX ? t : null;
}

const REASON_MESSAGE = `Give a reason (${REASON_MIN} to ${REASON_MAX} characters). Players are told it.`;

export interface ReissueInput {
  reason: string;
  startAt: Date;
  revealAt: Date;
  expiryMinutes?: number;
  roomId: string;
  roomPassword: string;
}

type ReissueParsed = { ok: true; data: ReissueInput } | { ok: false; message: string };

export function parseReissueInput(raw: unknown): ReissueParsed {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, message: "Send the details as a JSON object." };
  const b = raw as Record<string, unknown>;
  const reason = cleanReason(b.reason);
  if (!reason) return { ok: false, message: REASON_MESSAGE };
  const startAt = dateValue(b.startAt);
  if (startAt === "bad") return { ok: false, message: "Set the new start time." };
  const revealAt = dateValue(b.revealAt);
  if (revealAt === "bad") return { ok: false, message: "Set the new reveal time." };
  const roomId = optText(b.roomId, CREDENTIAL_MAX);
  const roomPassword = optText(b.roomPassword, CREDENTIAL_MAX);
  if (!roomId || roomId === "bad" || !roomPassword || roomPassword === "bad") {
    return { ok: false, message: `A reissue needs the new room ID and password (up to ${CREDENTIAL_MAX} characters each).` };
  }
  if (b.expiryMinutes !== undefined && !validExpiryMinutes(b.expiryMinutes)) {
    return { ok: false, message: "The expiry must be a whole number of minutes from 5 to 30." };
  }
  return {
    ok: true,
    data: { reason, startAt, revealAt, roomId, roomPassword, ...(b.expiryMinutes !== undefined ? { expiryMinutes: b.expiryMinutes as number } : {}) },
  };
}

export function parseCancelInput(raw: unknown): { ok: true; reason: string } | { ok: false; message: string } {
  const reason = raw && typeof raw === "object" ? cleanReason((raw as Record<string, unknown>).reason) : null;
  return reason ? { ok: true, reason } : { ok: false, message: REASON_MESSAGE };
}
