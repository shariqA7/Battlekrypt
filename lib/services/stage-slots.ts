// Stage slots: an organizer sells places in a LATER stage (semis, finals...) in advance.
//   direct   = a team not in the tournament buys straight into the stage (skips the earlier stages)
//   comeback = an eliminated team buys back in
// Payment is the same screenshot + transaction ID flow as an entry fee; the organizer approves.
// PRIVACY: nothing here is public. Only the buyer, the organizer and admins can read a purchase; the
// public offer (getStageSlotOffer) shows only counts and the viewer's own price, never who bought.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/services/notifications";
import { checkAgeGate } from "@/lib/services/age-gate";
import { checkTierEntryGate } from "@/lib/services/competitive-tiers";
import { findProofMatches, queueProofCheck } from "@/lib/services/proof-fingerprints";
import { normalizeProofInput } from "@/lib/proof-storage";
import { parseReference } from "@/lib/proof-match";
import { conditionsOf } from "@/lib/entry-conditions";
import { nextRefundStatus, type RefundAction, type RefundStatusKey } from "@/lib/refunds";
import { formatMoney } from "@/lib/money";
import { requiresClubTeam } from "@/lib/team-entry";
import {
  ELIGIBILITY_MESSAGE,
  SLOT_ERROR_MESSAGE,
  TIER_NO_SLOTS_MESSAGE,
  priceFor,
  salesCloseAt,
  salesOpen,
  slotEligibility,
  stageSellsSlots,
  tierCanSellSlots,
  validateSlotConfig,
  type StageSlotConfig,
  type StageSlotInput,
  type StageSlotKind,
} from "@/lib/stage-slots";

type Result<T> = { data: T } | { error: string; message?: string };

const HOLDING = ["pending", "approved"] as const;

const num = (d: { toString(): string } | null | undefined) => (d == null ? null : Number(d.toString()));

function configOf(s: {
  slotCount: number | null;
  slotCurrency: string | null;
  directPriceAmount: { toString(): string } | null;
  comebackPriceAmount: { toString(): string } | null;
  slotSalesCloseAt: Date | null;
}): StageSlotConfig {
  return {
    slotCount: s.slotCount,
    slotCurrency: s.slotCurrency,
    directPriceAmount: num(s.directPriceAmount),
    comebackPriceAmount: num(s.comebackPriceAmount),
    slotSalesCloseAt: s.slotSalesCloseAt,
  };
}

/** One lock per stage, so two buyers can't both take the last slot. Released when the transaction ends. */
async function lockStage(tx: Prisma.TransactionClient, stageId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`stageslots:${stageId}`}, 0))`;
}

// ---------------- organizer: set up the sale ----------------

export async function setStageSlots(stageId: string, organizerId: string, input: StageSlotInput): Promise<Result<StageSlotConfig>> {
  const stage = await prisma.stage.findUnique({ where: { id: stageId }, include: { tournament: true } });
  if (!stage) return { error: "not_found" };
  if (stage.tournament.organizerId !== organizerId) return { error: "forbidden" };
  if (["completed", "cancelled"].includes(stage.tournament.status) || stage.status !== "upcoming") {
    return { error: "closed", message: "This stage has already started or finished." };
  }

  const first = await prisma.stage.findFirst({ where: { tournamentId: stage.tournamentId }, orderBy: { order: "asc" }, select: { id: true } });
  if (first?.id === stage.id) {
    return { error: "first_stage", message: "The first stage is the normal registration. Slots can be sold for later stages." };
  }

  const current = configOf(stage);
  const next: StageSlotConfig = {
    slotCount: input.slotCount !== undefined ? input.slotCount : current.slotCount,
    slotCurrency: input.slotCurrency !== undefined ? input.slotCurrency : current.slotCurrency,
    directPriceAmount: input.directPriceAmount !== undefined ? input.directPriceAmount : current.directPriceAmount,
    comebackPriceAmount: input.comebackPriceAmount !== undefined ? input.comebackPriceAmount : current.comebackPriceAmount,
    slotSalesCloseAt: input.slotSalesCloseAt !== undefined ? input.slotSalesCloseAt : current.slotSalesCloseAt,
  };

  const invalid = validateSlotConfig(next, stage.startAt);
  if (invalid) return { error: "validation", message: invalid };

  const selling = stageSellsSlots(next);
  if (selling && !tierCanSellSlots(stage.tournament.competitiveTier)) {
    return { error: "tier_no_slots", message: TIER_NO_SLOTS_MESSAGE };
  }
  if (selling && stage.tournament.audienceScope !== "open" && next.directPriceAmount != null) {
    return { error: "institution_direct", message: "Direct entry isn't available for institute-only tournaments. Turn off the direct price (comebacks still work)." };
  }

  // Once someone has bought, the terms they paid under can't move; the organizer may add slots or extend the cutoff.
  const sold = await prisma.stageSlotPurchase.count({ where: { stageId, status: { in: [...HOLDING] } } });
  if (sold > 0) {
    const same = (a: number | null, b: number | null) => a === b;
    if (
      next.slotCurrency !== current.slotCurrency ||
      !same(next.directPriceAmount, current.directPriceAmount) ||
      !same(next.comebackPriceAmount, current.comebackPriceAmount)
    ) {
      return { error: "slots_locked", message: "Someone has already bought a slot, so the prices and currency can't change." };
    }
    if (next.slotCount == null || next.slotCount < sold) {
      return { error: "slots_locked", message: `${sold} slot${sold === 1 ? " is" : "s are"} already bought, so the count can't go lower.` };
    }
  }

  await prisma.stage.update({
    where: { id: stageId },
    data: {
      slotCount: selling || next.slotCount != null ? next.slotCount : null,
      slotCurrency: next.slotCurrency,
      directPriceAmount: next.directPriceAmount,
      comebackPriceAmount: next.comebackPriceAmount,
      slotSalesCloseAt: next.slotSalesCloseAt,
    },
  });
  return { data: next };
}

/** True when any stage of the tournament sells slots (used to stop moving it to S/National). */
export async function tournamentSellsSlots(tournamentId: string): Promise<boolean> {
  const stages = await prisma.stage.findMany({
    where: { tournamentId, slotCount: { gt: 0 } },
    select: { slotCount: true, slotCurrency: true, directPriceAmount: true, comebackPriceAmount: true, slotSalesCloseAt: true },
  });
  return stages.some((s) => stageSellsSlots(configOf(s)));
}

// ---------------- player: what can I buy? ----------------

// Team games: the buyer is a CLUB TEAM, so its registration is the one whose team entry is that club team.
// Solo games: the buyer's own registration.
async function buyerState(tournamentId: string, playerId: string, clubTeamId?: string | null) {
  const reg = await prisma.registration.findFirst({
    where: {
      tournamentId,
      status: { in: ["pending", "approved", "waitlisted"] },
      ...(clubTeamId ? { teamEntry: { clubTeamId } } : { OR: [{ playerId }, { teamEntry: { members: { some: { playerId } } } }] }),
    },
    select: { id: true, status: true, stageEntries: { select: { stageId: true } } },
  });
  if (!reg) return { reg: null, state: { inTournament: false as const } };
  return {
    reg,
    state: { inTournament: true as const, approved: reg.status === "approved", stageIdsHeld: reg.stageEntries.map((e) => e.stageId) },
  };
}

/**
 * What the public (and the signed-in viewer) sees about a stage's slots. Counts only: never who bought.
 * With a playerId it also says which kind the viewer would be buying and at what price.
 */
export async function getStageSlotOffer(stageId: string, playerId?: string | null, clubTeamId?: string | null) {
  const stage = await prisma.stage.findUnique({ where: { id: stageId }, include: { tournament: true } });
  if (!stage) return null;
  const config = configOf(stage);
  if (!stageSellsSlots(config) || !["published", "registration_open", "registration_closed", "in_progress"].includes(stage.tournament.status)) {
    return { selling: false as const };
  }
  const taken = await prisma.stageSlotPurchase.count({ where: { stageId, status: { in: [...HOLDING] } } });
  const now = new Date();
  const open = salesOpen(config, stage, now);
  const remaining = Math.max((config.slotCount ?? 0) - taken, 0);
  const base = {
    selling: true as const,
    stageName: stage.name,
    currency: config.slotCurrency,
    remaining,
    closesAt: salesCloseAt(config, stage.startAt),
    open: open && remaining > 0,
  };
  if (!playerId) return { ...base, directPrice: config.directPriceAmount, comebackPrice: config.comebackPriceAmount };

  const [stages, { state }, existing] = await Promise.all([
    prisma.stage.findMany({ where: { tournamentId: stage.tournamentId }, select: { id: true, order: true, status: true } }),
    buyerState(stage.tournamentId, playerId, clubTeamId),
    prisma.stageSlotPurchase.findFirst({
      where: { stageId, status: { in: [...HOLDING] }, ...(clubTeamId ? { clubTeamId } : { playerId }) },
      select: { id: true, status: true, kind: true },
    }),
  ]);
  // A team game is bought for a club team: until the viewer picks one there is nothing to price.
  if (requiresClubTeam(stage.tournament.mode) && !clubTeamId) return { ...base, needsTeam: true as const };
  if (existing) return { ...base, mine: { purchaseId: existing.id, status: existing.status, kind: existing.kind } };
  const elig = slotEligibility({ id: stage.id, order: stage.order, status: stage.status }, stages, state);
  if (!elig.ok) return { ...base, canBuy: false as const, reason: elig.reason, message: ELIGIBILITY_MESSAGE[elig.reason] };
  const price = priceFor(config, elig.kind);
  return { ...base, canBuy: price != null && base.open, kind: elig.kind, price };
}

// ---------------- player: buy ----------------

export interface PurchaseInput {
  stageId: string;
  playerId: string;
  payerUserId: string;
  paymentProofUrl?: string;
  paymentReference?: string;
  customFieldResponses?: unknown;
  /** Duo and squad games: the club team the slot is for. */
  clubTeamId?: string;
  /** Direct entry of a team: who plays (all on the club team's roster). Comebacks keep the team as it was. */
  memberPlayerIds?: string[];
}

function memberCap(mode: string, maxTeamSize: number | null) {
  if (mode === "solo") return 1;
  if (mode === "duo") return 2;
  return maxTeamSize ?? Infinity;
}

/** Who may act for a club team: the owner, or a player on THAT team (same rule as entering a tournament). */
async function clubTeamActor(userId: string, teamId: string) {
  const team = await prisma.clubTeam.findUnique({
    where: { id: teamId },
    include: { club: { select: { id: true, userId: true, status: true } } },
  });
  if (!team || team.club.status !== "approved") return null;
  if (team.club.userId !== userId) {
    const member = await prisma.clubRoster.findFirst({ where: { clubId: team.club.id, teamId: team.id, player: { userId } }, select: { id: true } });
    if (!member) return null;
  }
  return team;
}

export async function purchaseStageSlot(input: PurchaseInput): Promise<Result<{ id: string; kind: StageSlotKind; status: string }>> {
  const stage = await prisma.stage.findUnique({ where: { id: input.stageId }, include: { tournament: true } });
  if (!stage) return { error: "not_found" };
  const t = stage.tournament;
  if (!["published", "registration_open", "registration_closed", "in_progress"].includes(t.status)) {
    return { error: "registration_closed", message: "This tournament isn't open." };
  }
  const config = configOf(stage);
  if (!stageSellsSlots(config)) return { error: "not_selling", message: SLOT_ERROR_MESSAGE.not_selling };
  if (!tierCanSellSlots(t.competitiveTier)) return { error: "tier_no_slots", message: TIER_NO_SLOTS_MESSAGE };
  if (!salesOpen(config, stage, new Date())) return { error: "sales_closed", message: SLOT_ERROR_MESSAGE.sales_closed };

  // Duo and squad games are entered through a club team (see lib/team-entry.ts), so a slot is bought for one.
  const teamGame = requiresClubTeam(t.mode);
  let team: Awaited<ReturnType<typeof clubTeamActor>> = null;
  if (teamGame) {
    if (!input.clubTeamId) return { error: "club_required", message: "Choose the club team this slot is for." };
    team = await clubTeamActor(input.payerUserId, input.clubTeamId);
    if (!team) return { error: "not_authorized", message: "Only the club owner or a player on the club's roster can buy for this team." };
    if (team.gameId !== t.gameId) return { error: "game_mismatch", message: "That team doesn't play this tournament's game." };
  }

  const [stages, { reg, state }] = await Promise.all([
    prisma.stage.findMany({ where: { tournamentId: t.id }, select: { id: true, order: true, status: true } }),
    buyerState(t.id, input.playerId, team?.id),
  ]);
  const elig = slotEligibility({ id: stage.id, order: stage.order, status: stage.status }, stages, state);
  if (!elig.ok) return { error: elig.reason, message: ELIGIBILITY_MESSAGE[elig.reason] };
  const kind = elig.kind;
  const price = priceFor(config, kind);
  if (price == null || !config.slotCurrency) return { error: "kind_off", message: SLOT_ERROR_MESSAGE.kind_off };

  let memberIds: string[] = [];
  if (kind === "direct") {
    if (t.audienceScope !== "open") return { error: "institution_direct", message: "Direct entry isn't available for institute-only tournaments." };
    let playerIds = [input.playerId];
    if (team) {
      memberIds = [...new Set(input.memberPlayerIds ?? [])];
      if (memberIds.length === 0) return { error: "too_few_members", message: "Select at least one player." };
      if (memberIds.length > memberCap(t.mode, t.maxTeamSize)) return { error: "too_many_members", message: "Too many players selected for this tournament." };
      const roster = await prisma.clubRoster.findMany({ where: { teamId: team.id }, select: { playerId: true } });
      const onTeam = new Set(roster.map((r) => r.playerId));
      if (!memberIds.every((id) => onTeam.has(id))) return { error: "member_not_on_team", message: "Every selected player must be a current member of this team." };
      // No one on the team may already be in this tournament with another entry.
      const clash = await prisma.registration.findFirst({
        where: {
          tournamentId: t.id,
          status: { in: ["pending", "approved", "waitlisted"] },
          OR: [{ playerId: { in: memberIds } }, { teamEntry: { members: { some: { playerId: { in: memberIds } } } } }],
        },
        select: { id: true },
      });
      if (clash) return { error: "already_registered", message: "A player on this team is already registered for this tournament." };
      playerIds = memberIds;
    }
    // Money never replaces the entry rules: same age gate and tier rating gate as a normal entry.
    const age = await checkAgeGate(t.id, playerIds, { selfPlayerId: input.playerId });
    if ("error" in age) return { error: age.error, message: age.message };
    const gate = await checkTierEntryGate(t.id, team ? { clubTeamId: team.id } : { playerId: input.playerId });
    if ("error" in gate && gate.error === "tier_gate") return { error: "tier_gate", message: gate.message };
    const answers = (input.customFieldResponses ?? {}) as Record<string, unknown>;
    const unmet = conditionsOf(t.customFields).filter((c) => answers[c.key] !== "yes");
    if (unmet.length > 0) return { error: "conditions_not_met", message: `Confirm every entry condition first: ${unmet.map((c) => c.label).join(", ")}.` };
  }

  const reference = parseReference(input.paymentReference);
  if (!reference) return { error: "payment_reference_required", message: "Enter the transaction ID of your payment." };
  const proof = normalizeProofInput(input.paymentProofUrl, input.payerUserId);
  if (!proof) return { error: "invalid_payment_proof", message: "Upload a screenshot of your payment." };

  const created = await prisma.$transaction(async (tx) => {
    await lockStage(tx, stage.id);
    const taken = await tx.stageSlotPurchase.count({ where: { stageId: stage.id, status: { in: [...HOLDING] } } });
    if (taken >= (config.slotCount ?? 0)) return { error: "sold_out" as const };
    const dup = await tx.stageSlotPurchase.findFirst({
      where: { stageId: stage.id, status: { in: [...HOLDING] }, ...(team ? { clubTeamId: team.id } : { playerId: input.playerId }) },
      select: { id: true },
    });
    if (dup) return { error: "already_bought" as const };
    const row = await tx.stageSlotPurchase.create({
      data: {
        stageId: stage.id,
        tournamentId: t.id,
        kind,
        playerId: input.playerId,
        payerUserId: input.payerUserId,
        registrationId: kind === "comeback" ? reg?.id ?? null : null,
        clubTeamId: team?.id ?? null,
        teamName: team?.name ?? null,
        memberPlayerIds: kind === "direct" ? memberIds : [],
        customFieldResponses: input.customFieldResponses as Prisma.InputJsonValue | undefined,
        priceAmount: price,
        priceCurrency: config.slotCurrency!,
        paymentProofUrl: proof,
        paymentReference: reference.display,
      },
    });
    return { row };
  });
  if ("error" in created) {
    return created.error === "sold_out"
      ? { error: "sold_out", message: SLOT_ERROR_MESSAGE.sold_out }
      : { error: "already_bought", message: "You've already bought a slot for this stage." };
  }

  await queueProofCheck({ kind: "registration", refId: created.row.id, playerId: input.playerId, organizerId: t.organizerId }, proof, reference.key);
  const organizer = await prisma.organizerProfile.findUnique({ where: { id: t.organizerId }, select: { userId: true } });
  if (organizer) {
    await notify(organizer.userId, {
      type: "stage_slot_purchase",
      title: "A stage slot is waiting for approval",
      body: `${stage.name} · ${t.name}`,
      href: `/tournaments/${t.id}`,
    });
  }
  return { data: { id: created.row.id, kind, status: created.row.status } };
}

// ---------------- the buyer's own purchases ----------------

export async function getMyStageSlotPurchases(playerId: string) {
  return prisma.stageSlotPurchase.findMany({
    where: { playerId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, kind: true, status: true, priceAmount: true, priceCurrency: true, rejectReason: true, refundStatus: true, createdAt: true,
      stage: { select: { id: true, name: true, startAt: true } },
      tournament: { select: { id: true, slug: true, name: true } },
    },
  });
}

// ---------------- organizer: see and decide ----------------

export async function listStageSlotPurchases(tournamentId: string, organizerId: string): Promise<Result<unknown[]>> {
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { organizerId: true } });
  if (!t) return { error: "not_found" };
  if (t.organizerId !== organizerId) return { error: "forbidden" };
  const rows = await prisma.stageSlotPurchase.findMany({
    where: { tournamentId },
    orderBy: { createdAt: "desc" },
    include: { stage: { select: { id: true, name: true, order: true } }, player: { select: { id: true, firstName: true, lastName: true } } },
  });
  const matches = await findProofMatches("registration", rows.map((r) => r.id));
  return { data: rows.map((r) => ({ ...r, proofMatch: matches.get(r.id) ?? null })) };
}

type OwnedPurchase =
  | { error: "not_found" | "forbidden" }
  | { p: Prisma.StageSlotPurchaseGetPayload<{ include: { tournament: true; stage: true } }> };

async function ownedPurchase(purchaseId: string, organizerId: string): Promise<OwnedPurchase> {
  const p = await prisma.stageSlotPurchase.findUnique({ where: { id: purchaseId }, include: { tournament: true, stage: true } });
  if (!p) return { error: "not_found" };
  if (p.tournament.organizerId !== organizerId) return { error: "forbidden" };
  return { p };
}

export async function approveStageSlotPurchase(purchaseId: string, organizerId: string): Promise<Result<{ registrationId: string }>> {
  const o = await ownedPurchase(purchaseId, organizerId);
  if ("error" in o) return { error: o.error };
  const { p } = o;
  if (p.status !== "pending") return { error: "already_decided", message: "This purchase was already decided." };
  if (["completed", "cancelled"].includes(p.tournament.status)) return { error: "closed", message: "This tournament is over." };

  const out = await prisma.$transaction(async (tx): Promise<{ error: "already_registered" | "registration_gone" | "team_gone" } | { registrationId: string }> => {
    await lockStage(tx, p.stageId);
    let registrationId = p.registrationId;

    if (p.kind === "direct") {
      // Someone may have registered normally in the meantime.
      const clash = await tx.registration.findFirst({
        where: { tournamentId: p.tournamentId, playerId: p.playerId, status: { in: ["pending", "approved", "waitlisted"] } },
        select: { id: true },
      });
      const people = p.clubTeamId ? p.memberPlayerIds : [p.playerId];
      const clashes = await tx.registration.findFirst({
        where: {
          tournamentId: p.tournamentId,
          status: { in: ["pending", "approved", "waitlisted"] },
          OR: [{ playerId: { in: people } }, { teamEntry: { members: { some: { playerId: { in: people } } } } }],
        },
        select: { id: true },
      });
      if (clash || clashes) return { error: "already_registered" as const };
      // A club team enters as a team entry (tagged with the club, like any club entry); a solo player directly.
      let teamEntryId: string | null = null;
      if (p.clubTeamId) {
        const clubTeam = await tx.clubTeam.findUnique({ where: { id: p.clubTeamId }, select: { id: true, clubId: true, name: true } });
        if (!clubTeam) return { error: "team_gone" as const };
        const entry = await tx.teamEntry.create({
          data: {
            tournamentId: p.tournamentId,
            name: p.teamName ?? clubTeam.name,
            clubId: clubTeam.clubId,
            clubTeamId: clubTeam.id,
            members: { create: p.memberPlayerIds.map((playerId) => ({ playerId })) },
          },
        });
        teamEntryId = entry.id;
      }
      const reg = await tx.registration.create({
        data: {
          tournamentId: p.tournamentId,
          ...(teamEntryId ? { teamEntryId } : { playerId: p.playerId }),
          status: "approved",
          approvedAt: new Date(),
          paymentStatus: "paid",
          paymentProofUrl: p.paymentProofUrl,
          paymentReference: p.paymentReference,
          payerUserId: p.payerUserId,
          customFieldResponses: (p.customFieldResponses ?? undefined) as Prisma.InputJsonValue | undefined,
          fromStageSlot: true,
        },
      });
      registrationId = reg.id;
    } else {
      const reg = registrationId ? await tx.registration.findUnique({ where: { id: registrationId }, select: { id: true, status: true } }) : null;
      if (!reg || reg.status !== "approved") return { error: "registration_gone" as const };
    }

    await tx.stageEntry.createMany({ data: [{ stageId: p.stageId, registrationId: registrationId! }], skipDuplicates: true });
    await tx.stageSlotPurchase.update({ where: { id: p.id }, data: { status: "approved", decidedAt: new Date(), registrationId } });
    return { registrationId: registrationId! };
  });

  if ("error" in out) {
    return {
      error: out.error,
      message:
        out.error === "already_registered"
          ? "This player or team has since registered for the tournament. Reject the purchase and refund them."
          : out.error === "team_gone"
            ? "The club team no longer exists. Reject the purchase and refund them."
            : "The team's registration is no longer active.",
    };
  }
  if (p.payerUserId) {
    await notify(p.payerUserId, {
      type: "stage_slot_approved",
      title: "Your stage slot is confirmed",
      body: `${p.stage.name} · ${p.tournament.name}`,
      href: `/tournaments/${p.tournamentId}`,
    });
  }
  return { data: out };
}

export async function rejectStageSlotPurchase(purchaseId: string, organizerId: string, reason?: string): Promise<Result<{ id: string }>> {
  const o = await ownedPurchase(purchaseId, organizerId);
  if ("error" in o) return { error: o.error };
  const { p } = o;
  if (p.status !== "pending") return { error: "already_decided", message: "This purchase was already decided." };
  await prisma.stageSlotPurchase.update({
    where: { id: p.id },
    data: {
      status: "rejected",
      decidedAt: new Date(),
      rejectReason: reason?.trim().slice(0, 500) || null,
      // The buyer sent money with their request, so a rejection means the organizer owes it back.
      refundStatus: p.paymentProofUrl ? "owed" : "not_applicable",
      refundDecidedAt: p.paymentProofUrl ? new Date() : null,
    },
  });
  if (p.payerUserId) {
    await notify(p.payerUserId, {
      type: "stage_slot_rejected",
      title: "Your stage slot wasn't accepted",
      body: reason?.trim() ? reason.trim().slice(0, 200) : `${p.stage.name} · ${p.tournament.name}`,
      href: `/tournaments/${p.tournamentId}`,
    });
  }
  return { data: { id: p.id } };
}

// ---------------- refunds for rejected purchases ----------------
// The organizer sends the money back themselves (BattleKrypt never holds it) and records it here,
// with the same three actions as any other refund. The buyer is told at each step.

export async function actOnSlotRefund(purchaseId: string, organizerId: string, action: RefundAction): Promise<Result<{ status: string }>> {
  const o = await ownedPurchase(purchaseId, organizerId);
  if ("error" in o) return { error: o.error };
  const { p } = o;
  if (p.status !== "rejected") return { error: "not_allowed", message: "Only a rejected purchase has a refund." };
  const next = nextRefundStatus(action, p.refundStatus as RefundStatusKey);
  if (!next) return { error: "not_allowed", message: "That can't be done to this refund right now." };
  await prisma.stageSlotPurchase.update({ where: { id: p.id }, data: { refundStatus: next, refundDecidedAt: new Date() } });
  const fee = formatMoney(Number(p.priceAmount.toString()), p.priceCurrency);
  const text: Record<string, [string, string]> = {
    owed: [`Refund approved for ${p.tournament.name}`, `The organizer will send back your ${fee} for the ${p.stage.name} slot.`],
    declined: [`No refund for ${p.tournament.name}`, `The organizer decided not to refund your ${p.stage.name} slot.`],
    refunded: [`Refund sent for ${p.tournament.name}`, `The organizer says your ${fee} refund for the ${p.stage.name} slot has been sent.`],
  };
  if (p.payerUserId && text[next]) {
    await notify(p.payerUserId, { type: `refund_${next}`, title: text[next][0], body: text[next][1], href: next === "refunded" ? "/bookings#refunds" : `/tournaments/${p.tournamentId}` });
  }
  return { data: { status: next } };
}
