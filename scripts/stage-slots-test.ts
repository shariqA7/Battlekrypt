// Pure checks for lib/stage-slots.ts (no database). Run: npx tsx scripts/stage-slots-test.ts
import {
  tierCanSellSlots, validateSlotConfig, stageSellsSlots, salesOpen, salesCloseAt, priceFor, slotEligibility,
  type StageSlotConfig, type StageInfo,
} from "../lib/stage-slots";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };

// ---- tiers
ok("D, C, B, A and non-competitive events may sell slots", ["none", "D", "C", "B", "A"].every(tierCanSellSlots));
ok("S and National may not", !tierCanSellSlots("S") && !tierCanSellSlots("National"));

// ---- config
const start = new Date("2026-12-20T18:00:00Z");
const cfg = (o: Partial<StageSlotConfig> = {}): StageSlotConfig => ({
  slotCount: 4, slotCurrency: "USD", directPriceAmount: 50, comebackPriceAmount: 30, slotSalesCloseAt: null, ...o,
});
ok("a full setup is valid", validateSlotConfig(cfg(), start) === null);
ok("all blank = not selling, valid", validateSlotConfig(cfg({ slotCount: null, slotCurrency: null, directPriceAmount: null, comebackPriceAmount: null }), start) === null);
ok("a price without a count is rejected", validateSlotConfig(cfg({ slotCount: null }), start) !== null);
ok("zero or fractional slots rejected", validateSlotConfig(cfg({ slotCount: 0 }), start) !== null && validateSlotConfig(cfg({ slotCount: 2.5 }), start) !== null);
ok("more than 500 slots rejected", validateSlotConfig(cfg({ slotCount: 501 }), start) !== null);
ok("no currency rejected", validateSlotConfig(cfg({ slotCurrency: null }), start) !== null);
ok("a zero or negative price rejected", validateSlotConfig(cfg({ directPriceAmount: 0 }), start) !== null && validateSlotConfig(cfg({ comebackPriceAmount: -5 }), start) !== null);
ok("one price alone is fine (the other kind is off)", validateSlotConfig(cfg({ comebackPriceAmount: null }), start) === null && validateSlotConfig(cfg({ directPriceAmount: null }), start) === null);
ok("a count with no price at all is rejected", validateSlotConfig(cfg({ directPriceAmount: null, comebackPriceAmount: null }), start) !== null);
ok("cutoff after the stage start rejected", validateSlotConfig(cfg({ slotSalesCloseAt: new Date("2026-12-20T19:00:00Z") }), start) !== null);
ok("cutoff before the start accepted", validateSlotConfig(cfg({ slotSalesCloseAt: new Date("2026-12-20T12:00:00Z") }), start) === null);

ok("selling needs count, currency and a price", stageSellsSlots(cfg()) && !stageSellsSlots(cfg({ slotCount: 0 })) && !stageSellsSlots(cfg({ slotCurrency: null })) && !stageSellsSlots(cfg({ directPriceAmount: null, comebackPriceAmount: null })));
ok("price per kind; blank price = that kind is off", priceFor(cfg(), "direct") === 50 && priceFor(cfg(), "comeback") === 30 && priceFor(cfg({ comebackPriceAmount: null }), "comeback") === null);

// ---- sales window
ok("cutoff defaults to the stage start", salesCloseAt(cfg(), start)?.getTime() === start.getTime());
ok("the organizer's cutoff wins", salesCloseAt(cfg({ slotSalesCloseAt: new Date("2026-12-20T12:00:00Z") }), start)?.toISOString() === "2026-12-20T12:00:00.000Z");
const before = new Date("2026-12-20T11:00:00Z");
const upcoming = { startAt: start, status: "upcoming" };
ok("open before the cutoff", salesOpen(cfg({ slotSalesCloseAt: new Date("2026-12-20T12:00:00Z") }), upcoming, before));
ok("closed after the organizer's cutoff", !salesOpen(cfg({ slotSalesCloseAt: new Date("2026-12-20T12:00:00Z") }), upcoming, new Date("2026-12-20T12:00:01Z")));
ok("closed once the stage start passes (no cutoff set)", !salesOpen(cfg(), upcoming, new Date("2026-12-20T18:00:01Z")));
ok("closed when the stage is live or completed", !salesOpen(cfg(), { startAt: start, status: "live" }, before) && !salesOpen(cfg(), { startAt: start, status: "completed" }, before));
ok("no start and no cutoff: open while upcoming", salesOpen(cfg(), { startAt: null, status: "upcoming" }, before));

// ---- direct vs comeback
const Q: StageInfo = { id: "q", order: 1, status: "completed" };
const SF: StageInfo = { id: "sf", order: 2, status: "upcoming" };
const F: StageInfo = { id: "f", order: 3, status: "upcoming" };
const stages = [Q, SF, F];
ok("not in the tournament -> direct", JSON.stringify(slotEligibility(F, stages, { inTournament: false })) === JSON.stringify({ ok: true, kind: "direct" }));
ok("in, qualifiers over, holds nothing later -> comeback", JSON.stringify(slotEligibility(SF, stages, { inTournament: true, approved: true, stageIdsHeld: ["q"] })) === JSON.stringify({ ok: true, kind: "comeback" }));
ok("eliminated in qualifiers can buy straight into the final", JSON.stringify(slotEligibility(F, stages, { inTournament: true, approved: true, stageIdsHeld: ["q"] })) === JSON.stringify({ ok: true, kind: "comeback" }));
ok("holding no entry yet counts as the first stage", JSON.stringify(slotEligibility(SF, stages, { inTournament: true, approved: true, stageIdsHeld: [] })) === JSON.stringify({ ok: true, kind: "comeback" }));
const qLive: StageInfo = { ...Q, status: "live" };
const live = slotEligibility(SF, [qLive, SF, F], { inTournament: true, approved: true, stageIdsHeld: ["q"] });
ok("still playing the first stage -> not allowed", !live.ok && live.reason === "still_in");
const alive = slotEligibility(F, [Q, { ...SF, status: "live" }, F], { inTournament: true, approved: true, stageIdsHeld: ["q", "sf"] });
ok("still alive in the semis -> can't buy the final", !alive.ok && alive.reason === "still_in");
const out = slotEligibility(F, [Q, { ...SF, status: "completed" }, F], { inTournament: true, approved: true, stageIdsHeld: ["q", "sf"] });
ok("out after the semis -> comeback into the final", out.ok && out.kind === "comeback");
const already = slotEligibility(SF, stages, { inTournament: true, approved: true, stageIdsHeld: ["q", "sf"] });
ok("already in the stage -> not allowed", !already.ok && already.reason === "already_in_stage");
const later = slotEligibility(SF, stages, { inTournament: true, approved: true, stageIdsHeld: ["q", "f"] });
ok("already holds a later stage -> not allowed", !later.ok && later.reason === "already_in_stage");
const pending = slotEligibility(SF, stages, { inTournament: true, approved: false, stageIdsHeld: [] });
ok("registration still pending -> not allowed", !pending.ok && pending.reason === "pending_approval");

console.log(fails === 0 ? "\nAll checks passed." : `\n${fails} check(s) failed.`);
process.exit(fails === 0 ? 0 : 1);
