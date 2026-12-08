// Stage slots (pure rules, no database): an organizer sells places in a LATER stage in advance.
//   direct   = a team that is not in the tournament buys straight into the stage (skips earlier stages)
//   comeback = a team that was eliminated buys back in
// A bought slot is private: nothing public shows how a team got into a stage. Keep it that way when
// adding screens: only the buyer, the organizer and admins may see a purchase.
// S and National tier events can never sell slots; money must not stand in for earning a place there.

export type StageSlotKind = "direct" | "comeback";

/** Tiers that may NOT sell stage slots. */
export const NO_SLOT_TIERS: readonly string[] = ["S", "National"];

export function tierCanSellSlots(tier: string): boolean {
  return !NO_SLOT_TIERS.includes(tier);
}

export const TIER_NO_SLOTS_MESSAGE =
  "S and National tier events can't sell stage slots. Remove the paid slots, or choose a lower tier.";

export interface StageSlotConfig {
  slotCount: number | null;
  slotCurrency: string | null;
  directPriceAmount: number | null;
  comebackPriceAmount: number | null;
  slotSalesCloseAt: Date | null;
}

export interface StageSlotInput {
  slotCount?: number | null;
  slotCurrency?: string | null;
  directPriceAmount?: number | null;
  comebackPriceAmount?: number | null;
  slotSalesCloseAt?: Date | null;
}

const MAX_SLOTS = 500;

/** A stage sells slots when it has a count above zero and at least one price. */
export function stageSellsSlots(c: StageSlotConfig): boolean {
  if (!c.slotCount || c.slotCount <= 0 || !c.slotCurrency) return false;
  return (c.directPriceAmount ?? 0) > 0 || (c.comebackPriceAmount ?? 0) > 0;
}

/** Returns an error message, or null when the setup is fine. The merged (existing + changed) config goes in. */
export function validateSlotConfig(c: StageSlotConfig, stageStartAt: Date | null): string | null {
  const anything = c.slotCount != null || c.directPriceAmount != null || c.comebackPriceAmount != null;
  if (!anything) return null; // all blank = not selling
  if (c.slotCount == null || !Number.isInteger(c.slotCount) || c.slotCount < 1 || c.slotCount > MAX_SLOTS) {
    return `Slots must be a whole number from 1 to ${MAX_SLOTS}.`;
  }
  if (!c.slotCurrency) return "Choose the currency the slots are priced in.";
  for (const [label, v] of [["Direct price", c.directPriceAmount], ["Comeback price", c.comebackPriceAmount]] as const) {
    if (v != null && (!Number.isFinite(v) || v <= 0)) return `${label} must be more than zero, or left blank to turn it off.`;
  }
  if (c.directPriceAmount == null && c.comebackPriceAmount == null) return "Set a direct price, a comeback price, or both.";
  if (c.slotSalesCloseAt && stageStartAt && c.slotSalesCloseAt > stageStartAt) {
    return "Sales must close before the stage starts.";
  }
  return null;
}

/** When sales close: the organizer's cutoff, else the stage's start time, else never (until the stage leaves "upcoming"). */
export function salesCloseAt(c: Pick<StageSlotConfig, "slotSalesCloseAt">, stageStartAt: Date | null): Date | null {
  return c.slotSalesCloseAt ?? stageStartAt ?? null;
}

export function salesOpen(
  c: Pick<StageSlotConfig, "slotSalesCloseAt">,
  stage: { startAt: Date | null; status: string },
  now: Date
): boolean {
  if (stage.status !== "upcoming") return false;
  const close = salesCloseAt(c, stage.startAt);
  return !close || now < close;
}

export function priceFor(c: StageSlotConfig, kind: StageSlotKind): number | null {
  const v = kind === "direct" ? c.directPriceAmount : c.comebackPriceAmount;
  return v != null && v > 0 ? v : null;
}

// ---- what kind of purchase is this buyer making? ----------------------------------------------

export interface StageInfo {
  id: string;
  order: number;
  status: string; // upcoming / live / completed
}

export type BuyerState =
  | { inTournament: false }
  | { inTournament: true; approved: boolean; stageIdsHeld: string[] };

export type Eligibility =
  | { ok: true; kind: StageSlotKind }
  | { ok: false; reason: "pending_approval" | "still_in" | "already_in_stage" };

/**
 * Not in the tournament -> direct. In it and eliminated -> comeback. Still alive -> not allowed.
 * A team's "current stage" is the latest stage it holds an entry in (the first stage when it holds none).
 * It is eliminated when that stage is completed and it holds nothing in a later stage.
 */
export function slotEligibility(target: StageInfo, allStages: StageInfo[], buyer: BuyerState): Eligibility {
  if (!buyer.inTournament) return { ok: true, kind: "direct" };
  if (!buyer.approved) return { ok: false, reason: "pending_approval" };
  if (buyer.stageIdsHeld.includes(target.id)) return { ok: false, reason: "already_in_stage" };

  const ordered = [...allStages].sort((a, b) => a.order - b.order);
  const held = ordered.filter((s) => buyer.stageIdsHeld.includes(s.id));
  const current = held.length ? held[held.length - 1] : ordered[0];
  if (!current) return { ok: false, reason: "still_in" };
  // Already holds a LATER stage than the one being bought: nothing to buy back into.
  if (current.order > target.order) return { ok: false, reason: "already_in_stage" };
  if (current.order === target.order) return { ok: false, reason: "still_in" };
  return current.status === "completed" ? { ok: true, kind: "comeback" } : { ok: false, reason: "still_in" };
}

export const ELIGIBILITY_MESSAGE: Record<"pending_approval" | "still_in" | "already_in_stage", string> = {
  pending_approval: "Your registration is still waiting for approval.",
  still_in: "You're still in the running. You can buy a slot once you're out of the earlier stage.",
  already_in_stage: "You're already in this stage or a later one.",
};

export const SLOT_ERROR_MESSAGE = {
  not_selling: "This stage isn't selling slots.",
  sales_closed: "Sales for this stage have closed.",
  sold_out: "Every slot for this stage is taken.",
  kind_off: "That kind of slot isn't on sale for this stage.",
} as const;
