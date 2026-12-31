// Scan packs: extra result-import scans an organizer buys on top of the plan (pure: no database).
// The organizer pays outside the app and uploads proof; an admin approves and the scans are added.
import { isSupportedCurrency } from "@/lib/money";

export const MAX_PACKS_PER_REQUEST = 20;
export const MIN_PACK_SIZE = 100;
export const MAX_PACK_SIZE = 100_000;

/** How many packs: a whole number from 1 to MAX_PACKS_PER_REQUEST (a digit string is fine), or null. */
export function parsePacks(v: unknown): number | null {
  const n = typeof v === "string" && /^\d{1,3}$/.test(v.trim()) ? Number(v.trim()) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_PACKS_PER_REQUEST ? n : null;
}

/** Scans and the price to pay for some packs; money is rounded to cents. */
export function packTotals(packs: number, packSize: number, unitPrice: number): { scans: number; total: number } {
  return { scans: packs * packSize, total: Math.round(unitPrice * packs * 100) / 100 };
}

export interface PackSettingsInput {
  importEnabled?: boolean;
  scanPackSize?: number;
  /** null = packs are not for sale yet */
  scanPackPriceAmount?: number | null;
  scanPackPriceCurrency?: string | null;
}

/** What an admin may change about the import feature and the pack offer. Returns only the fields that were sent. */
export function parsePackSettings(raw: unknown): { ok: true; value: PackSettingsInput } | { ok: false; message: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, message: "Nothing to change." };
  const src = raw as Record<string, unknown>;
  const out: PackSettingsInput = {};
  if ("importEnabled" in src) {
    if (typeof src.importEnabled !== "boolean") return { ok: false, message: "Screenshot import must be on or off." };
    out.importEnabled = src.importEnabled;
  }
  if ("scanPackSize" in src) {
    const n = src.scanPackSize;
    if (typeof n !== "number" || !Number.isInteger(n) || n < MIN_PACK_SIZE || n > MAX_PACK_SIZE) {
      return { ok: false, message: `A pack must hold ${MIN_PACK_SIZE.toLocaleString("en-US")} to ${MAX_PACK_SIZE.toLocaleString("en-US")} scans.` };
    }
    out.scanPackSize = n;
  }
  if ("scanPackPriceAmount" in src) {
    const a = src.scanPackPriceAmount;
    if (a === null) out.scanPackPriceAmount = null;
    else if (typeof a === "number" && Number.isFinite(a) && a > 0 && a <= 10_000_000) out.scanPackPriceAmount = Math.round(a * 100) / 100;
    else return { ok: false, message: "The pack price must be more than 0, or empty for \"not for sale\"." };
  }
  if ("scanPackPriceCurrency" in src) {
    const c = src.scanPackPriceCurrency;
    if (c === null) out.scanPackPriceCurrency = null;
    else if (typeof c === "string" && isSupportedCurrency(c)) out.scanPackPriceCurrency = c;
    else return { ok: false, message: "That currency isn't supported." };
  }
  return { ok: true, value: out };
}
