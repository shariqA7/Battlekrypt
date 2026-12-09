// Shared HTTP error mapping for the stage-slot routes.
import { NextResponse } from "next/server";

const STATUS: Record<string, number> = {
  not_found: 404,
  forbidden: 403,
  validation: 400,
  invalid_payment_proof: 400,
  payment_reference_required: 400,
  conditions_not_met: 400,
  consent_required: 403,
  age_restricted: 403,
  birth_date_required: 403,
  tier_gate: 403,
  club_required: 403,
};

export function slotFail(result: { error: string; message?: string }) {
  return NextResponse.json(
    { error: { code: result.error, message: result.message ?? "Couldn't complete that." } },
    { status: STATUS[result.error] ?? 409 }
  );
}

/** A date from a request body: a valid ISO string, null to clear, or undefined to leave alone. */
export function dateField(v: unknown): Date | null | undefined | "invalid" {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? "invalid" : d;
}

/** A positive number from a body: number, null/"" to clear, undefined to leave alone, "invalid" otherwise. */
export function moneyField(v: unknown): number | null | undefined | "invalid" {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : "invalid";
}
