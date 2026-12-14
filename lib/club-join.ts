// Club join links (pure rules, no database). The owner shares a link; whoever opens it signs in (or makes an
// account) and joins the roster through the same limits and roster rules as an invitation.
// A link is capped (uses) and expires, and the owner can switch it off at any time.
import { randomBytes } from "crypto";

export const DEFAULT_EXPIRY_DAYS = 7;
export const MAX_EXPIRY_DAYS = 30;
export const DEFAULT_MAX_USES = 10;
export const MAX_MAX_USES = 100;
export const MAX_ACTIVE_LINKS = 10;

export type LinkState = "ok" | "revoked" | "expired" | "used_up";

export function linkState(l: { revokedAt: Date | null; expiresAt: Date; uses: number; maxUses: number }, now: Date): LinkState {
  if (l.revokedAt) return "revoked";
  if (l.expiresAt <= now) return "expired";
  if (l.uses >= l.maxUses) return "used_up";
  return "ok";
}

export const LINK_STATE_MESSAGE: Record<Exclude<LinkState, "ok">, string> = {
  revoked: "The club owner switched this link off. Ask them for a new one.",
  expired: "This link has expired. Ask the club owner for a new one.",
  used_up: "This link has been used the most times it allows. Ask the club owner for a new one.",
};

export function cleanLinkOptions(input: { expiresInDays?: unknown; maxUses?: unknown }): { ok: true; expiresInDays: number; maxUses: number } | { ok: false; message: string } {
  const days = input.expiresInDays == null || input.expiresInDays === "" ? DEFAULT_EXPIRY_DAYS : Number(input.expiresInDays);
  const uses = input.maxUses == null || input.maxUses === "" ? DEFAULT_MAX_USES : Number(input.maxUses);
  if (!Number.isInteger(days) || days < 1 || days > MAX_EXPIRY_DAYS) return { ok: false, message: `A link can last from 1 to ${MAX_EXPIRY_DAYS} days.` };
  if (!Number.isInteger(uses) || uses < 1 || uses > MAX_MAX_USES) return { ok: false, message: `A link can be used from 1 to ${MAX_MAX_USES} times.` };
  return { ok: true, expiresInDays: days, maxUses: uses };
}

/** 22 URL-safe characters (128 bits): not guessable. */
export function newJoinCode(): string {
  return randomBytes(16).toString("base64url");
}

export function isJoinCode(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9_-]{22}$/.test(v);
}
