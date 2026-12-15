// GET  /api/tournaments  — public browse/search/filter
// POST /api/tournaments  — organizer creates a draft tournament
import { parseSeatSettings } from "@/lib/seat-settings";
import { createRooms } from "@/lib/services/rooms";
import { getViewerRegion } from "@/lib/services/viewer-region";
import { parseVenue } from "@/lib/venue-input";
import { parsePrizeTiers, checkAgainstPool } from "@/lib/services/prize-tiers";
import { parsePrizeAwards, checkPrizeBreakdown } from "@/lib/prize-awards";
import { getFeatureFlags } from "@/lib/services/feature-flags";
import { currenciesNotEnabled } from "@/lib/services/currencies";
import { isCountryCode, isRegionKey, countryFromText } from "@/lib/geo-data";
import { isAgeRequirement } from "@/lib/age";
import { parentalConsentOn } from "@/lib/services/feature-flags";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { listTournaments, createTournament } from "@/lib/services/tournaments";

import { resolveCreateMoney } from "@/lib/money";
import { parseRuleList } from "@/lib/rules";
import { PlanLimitError } from "@/lib/services/plan-gates";
import { TrustLimitError } from "@/lib/services/organizer-trust";
import { banGuard } from "@/lib/services/bans";

function moneyError(message: string) {
  return NextResponse.json(
    { error: { code: "validation_error", message } },
    { status: 400 }
  );
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  const region = await getViewerRegion();
  const result = await listTournaments({
    viewerCountry: region.showAll ? undefined : region.country,
    game: searchParams.get("game") ?? undefined,
    type: (searchParams.get("type") as never) ?? undefined,
    mode: (searchParams.get("mode") as never) ?? undefined,
    entryType: (searchParams.get("entryType") as never) ?? undefined,
    audienceScope: (searchParams.get("audienceScope") as never) ?? undefined,
    venueType: (searchParams.get("venueType") as never) ?? undefined,
    country: isCountryCode(searchParams.get("country")) ? (searchParams.get("country") as string) : undefined,
    region: isRegionKey(searchParams.get("region")) ? (searchParams.get("region") as never) : undefined,
    search: searchParams.get("search") ?? undefined,
    page: Number(searchParams.get("page")) || undefined,
    limit: Number(searchParams.get("limit")) || undefined,
  });

  return NextResponse.json(result);
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: { code: "unauthenticated", message: "Sign in required." } },
      { status: 401 }
    );
  }

  const banned = await banGuard(user.id);
  if (banned) return banned;

  const organizerProfile = await prisma.organizerProfile.findUnique({
    where: { userId: user.id },
  });

  if (!organizerProfile) {
    return NextResponse.json(
      {
        error: {
          code: "not_organizer",
          message: "Complete organizer onboarding before creating tournaments.",
        },
      },
      { status: 403 }
    );
  }

  const body = await request.json();

  // NOTE: this is intentionally minimal validation for the scaffold.
  // Before real use, replace with a schema validator (e.g. zod) matching
  // the payload shape documented in api-contract-phase1.md.
  if (!body.gameId || !body.name || !body.type || !body.mode || !body.maxTeams || !body.format || !body.entryType) {
    return NextResponse.json(
      { error: { code: "validation_error", message: "Missing required fields." } },
      { status: 400 }
    );
  }

  // Money: the API is public and the DB accepts any string, so enforce the
  // supported currencies / sane amounts here, not just in the form.
  const money = resolveCreateMoney({
    entryType: body.entryType,
    entryFee: body.entryFee,
    prizePool: body.prizePool,
  });
  if (!money.ok) return moneyError(money.message);
  const tiers = parsePrizeTiers(body.prizeTiers);
  if (!tiers.ok) return moneyError(tiers.message);
  const tierError = checkAgainstPool(tiers.tiers, money.prizePool?.amount);
  if (tierError) return moneyError(tierError);
  const awards = parsePrizeAwards(body.prizeAwards);
  if (!awards.ok) return moneyError(awards.message);

  // Admin feature switches: awards and conditions can only be added while on.
  const flags = await getFeatureFlags();
  if (!flags.specialAwards && awards.awards.length > 0) return moneyError("Special awards are switched off on this site.");
  if (
    !flags.entryConditions &&
    Array.isArray(body.customFields) &&
    body.customFields.some((f: { type?: string }) => f?.type === "condition")
  ) {
    return moneyError("Entry conditions are switched off on this site.");
  }
  // The whole pool must be assigned: places + cash awards = the pool.
  const breakdownError = flags.prizeBreakdown
    ? checkPrizeBreakdown({ pool: money.prizePool?.amount, tiers: tiers.tiers, awards: awards.awards })
    : null;
  if (breakdownError) return moneyError(breakdownError);

  // A valid currency can still be switched off by an admin (/admin/currencies).
  const disabled = await currenciesNotEnabled([money.entryFee?.currency, money.prizePool?.currency]);
  if (disabled) return moneyError(disabled);

  // Country: ISO code, or null/absent = worldwide. If the organizer didn't
  // choose, default to their own country when it's recognisable.
  if (body.country !== undefined && body.country !== null && body.country !== "" && !isCountryCode(body.country)) {
    return moneyError("country must be a supported country code, or empty for worldwide.");
  }
  const country: string | null =
    body.country === undefined
      ? countryFromText(organizerProfile.country)
      : body.country || null;

  // Rules: structured objects, or plain strings from older clients.
  const rules = parseRuleList(body.rules);
  if (!rules.ok) return moneyError(rules.message);

  const VALID_TIERS = ["none", "D", "C", "B", "A", "S", "National"];
  if (body.competitiveTier !== undefined && !VALID_TIERS.includes(body.competitiveTier)) {
    return NextResponse.json(
      { error: { code: "validation_error", message: "competitiveTier must be one of none/D/C/B/A/S/National." } },
      { status: 400 }
    );
  }

  if (body.audienceScope !== undefined && !["open", "institution"].includes(body.audienceScope)) {
    return moneyError("audienceScope must be open or institution.");
  }

  if (body.minAge !== undefined && !isAgeRequirement(body.minAge)) {
    return moneyError("minAge must be 13, 16 or 18.");
  }

  if (body.requireParentalConsent !== undefined && typeof body.requireParentalConsent !== "boolean") {
    return moneyError("requireParentalConsent must be true or false.");
  }
  if (body.requireParentalConsent === true && !(await parentalConsentOn())) {
    return moneyError("Parental consent isn't switched on for this site yet.");
  }

  const venue = parseVenue(body);
  if (!venue.ok) return moneyError(venue.message);

  const seat = parseSeatSettings(body);
  if (!seat.ok) return moneyError(seat.message);
  // With rooms, the total seats ARE the rooms' seats (thousands of teams = many rooms).
  const roomPlan = seat.value.rooms;
  const totalTeams = roomPlan ? roomPlan.count * roomPlan.capacity : body.maxTeams;

  const tournament = await createTournament({
    organizerId: organizerProfile.id,
    gameId: body.gameId,
    name: body.name,
    description: body.description,
    bannerUrl: body.bannerUrl,
    type: body.type,
    mode: body.mode,
    maxTeamSize: body.maxTeamSize,
    maxTeams: totalTeams,
    playersPerRoom: body.playersPerRoom,
    waitlistEnabled: seat.value.waitlistEnabled,
    payWindowMinutes: seat.value.payWindowMinutes,
    refundPolicy: seat.value.refundPolicy,
    refundCutoffHours: seat.value.refundCutoffHours,
    rejoinCooldownHours: seat.value.rejoinCooldownHours,
    teamsPerRoom: roomPlan?.capacity,
    format: body.format,
    entryType: body.entryType,
    entryFeeAmount: money.entryFee?.amount,
    entryFeeCurrency: money.entryFee?.currency,
    paymentInstructions: body.paymentInstructions,
    prizePoolAmount: money.prizePool?.amount,
    prizePoolCurrency: money.prizePool?.currency,
    competitiveTier: body.competitiveTier,
    audienceScope: body.audienceScope,
    minAge: body.minAge,
    requireParentalConsent: body.requireParentalConsent,
    requireFreshInstitutionProof: body.requireFreshInstitutionProof === true,
    ...venue.value,
    country,
    prizeTiers: tiers.tiers,
    prizeAwards: awards.awards,
    customFields: body.customFields,
    rules: rules.value,
    startAt: body.startAt ? new Date(body.startAt) : undefined,
  }).catch((err: unknown) => {
    // Plan limits (tournaments per month / games hosted) come back as a 403.
    if (err instanceof PlanLimitError) return err;
    if (err instanceof TrustLimitError) return err;
    throw err;
  });

  if (tournament instanceof PlanLimitError) {
    return NextResponse.json(
      { error: { code: tournament.code, message: tournament.message } },
      { status: 403 }
    );
  }

  if (tournament instanceof TrustLimitError) {
    return NextResponse.json(
      { error: { code: tournament.code, message: tournament.message } },
      { status: tournament.code === "fx_unavailable" ? 503 : 409 }
    );
  }

  // Build the rooms. Room 1 starts when the tournament does unless the organizer chose another time.
  if (roomPlan) {
    const made = await createRooms(tournament.id, organizerProfile.id, { ...roomPlan, firstStartAt: roomPlan.firstStartAt ?? tournament.startAt ?? null });
    if ("error" in made && made.error) console.error("createRooms after create failed", made);
  }

  return NextResponse.json(tournament, { status: 201 });
}
