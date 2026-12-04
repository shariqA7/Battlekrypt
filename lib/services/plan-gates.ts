// Plan-based gates for organizers (spec §7). Clubs' limits live in
// lib/club-limits.ts + lib/services/club-roster.ts.
//
// These only ever block CREATING more organizer-side content (tournaments,
// games hosted, templates). They never touch anything a player does —
// joining, playing, rating — per the spec's "free never gates competition"
// guardrail. Downgrading never deletes anything: existing tournaments and
// templates stay, the organizer just can't create more past the free limits.

import { prisma } from "@/lib/prisma";
import { resolvePlan } from "@/lib/plans";
import { roomLimitMessage, roomLimitReached } from "@/lib/match-rooms";

export type PlanLimitCode = "tournament_limit" | "game_limit" | "template_limit" | "room_limit";

export class PlanLimitError extends Error {
  readonly code: PlanLimitCode;
  constructor(code: PlanLimitCode, message: string) {
    super(message);
    this.name = "PlanLimitError";
    this.code = code;
  }
}

type OrganizerPlanHolder = {
  id: string;
  planCode: string;
  planExpiresAt: Date | null;
  nextPlanCode?: string | null;
  nextPlanStartsAt?: Date | null;
  nextPlanDays?: number | null;
};

// Start of the current calendar month, UTC. (Server-side and timezone-free
// on purpose: "per month" resets at the same instant for everyone.)
export function startOfMonthUtc(now: Date = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

// How many events of one kind a plan allows per month. Tournaments, leagues and scrims each have
// their own limit (null = unlimited).
const MONTHLY_LIMIT_KEY = {
  tournament: "maxTournamentsPerMonth",
  league: "maxLeaguesPerMonth",
  scrim: "maxScrimsPerMonth",
} as const;
const MONTHLY_NOUN = { tournament: "tournaments", league: "leagues", scrim: "scrims" } as const;

// Throws PlanLimitError if this organizer's plan doesn't allow creating
// another event of this kind (this month, or in a new game).
export async function assertOrganizerCanCreateTournament(
  organizer: OrganizerPlanHolder,
  gameId: string,
  opts: { skipMonthly?: boolean; type?: "tournament" | "league" | "scrim" } = {}
) {
  const { limits } = await resolvePlan("organizer", organizer);

  // Days of a recurring series are limited by the series limits instead, not one-by-one here.
  const kind = opts.type ?? "tournament";
  const monthly = limits[MONTHLY_LIMIT_KEY[kind]];
  if (monthly !== null && !opts.skipMonthly) {
    const thisMonth = await prisma.tournament.count({
      where: {
        organizerId: organizer.id,
        type: kind,
        status: { not: "cancelled" },
        seriesId: null,
        createdAt: { gte: startOfMonthUtc() },
      },
    });
    if (thisMonth >= monthly) {
      throw new PlanLimitError(
        "tournament_limit",
        monthly === 0
          ? `Your plan doesn't include ${MONTHLY_NOUN[kind]}. Upgrade to host them.`
          : `Your plan allows ${monthly} ${MONTHLY_NOUN[kind]} per month. Upgrade to host more.`
      );
    }
  }

  if (limits.maxGames !== null) {
    const rows = await prisma.tournament.findMany({
      where: { organizerId: organizer.id, status: { not: "cancelled" } },
      select: { gameId: true },
      distinct: ["gameId"],
    });
    const games = new Set(rows.map((r) => r.gameId));
    if (!games.has(gameId) && games.size >= limits.maxGames) {
      throw new PlanLimitError(
        "game_limit",
        `Your plan lets you host in ${limits.maxGames} games. Upgrade to host in more.`
      );
    }
  }
}

// Returns an error message if the organizer can't save another template,
// or null if they can.
export async function checkOrganizerCanSaveTemplate(organizer: OrganizerPlanHolder) {
  const { limits } = await resolvePlan("organizer", organizer);
  if (limits.maxTemplates === null) return null;

  const count = await prisma.tournamentTemplate.count({ where: { organizerId: organizer.id } });
  if (count >= limits.maxTemplates) {
    return `Your plan allows ${limits.maxTemplates} saved template${
      limits.maxTemplates === 1 ? "" : "s"
    }. Upgrade to save more.`;
  }
  return null;
}

// Throws PlanLimitError if the group (or the session, when it has no groups) already has as many match
// rooms as this organizer's plan allows. It only blocks ADDING: rooms made under a bigger plan stay.
export async function assertOrganizerCanAddRoom(
  organizer: OrganizerPlanHolder,
  scope: { tournamentId: string; groupId: string | null }
) {
  const { limits } = await resolvePlan("organizer", organizer);
  if (limits.maxRoomsPerGroup === null) return;
  const existing = await prisma.matchRoom.count({
    where: { tournamentId: scope.tournamentId, groupId: scope.groupId },
  });
  if (roomLimitReached(limits.maxRoomsPerGroup, existing)) {
    throw new PlanLimitError("room_limit", roomLimitMessage(limits.maxRoomsPerGroup));
  }
}
