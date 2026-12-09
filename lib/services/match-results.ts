// Per-match results. A match is a MatchRoom (a room the teams of a group play: its map, time and room
// details live there); each team's placement and kills in it is a MatchResult row. The tables are built
// from them: one per group (or one for the whole tournament when it has no groups), plus "All groups".
// Points are worked out when read, from placement, kills and the points table (lib/scoring.ts), so changing
// the table re-scores everything. Teams are ranked by total points, then by the tournament's tie-break order.
// When the organizer publishes, the overall rank and points are copied onto the entries, which is what
// prizes, payouts and ratings already read.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { roomLabel, inPlayOrder } from "@/lib/rooms";
import { groupsHiddenFromPlayers } from "@/lib/group-draw";
import {
  buildStandings, DEFAULT_TIE_ORDER, parseScoring, scoringPresetFor, validateMatchRows,
  type MatchResultRow, type Scoring, type Standing,
} from "@/lib/scoring";
import { sumKills, validatePlayerKills } from "@/lib/fraggers";
import { publicName } from "@/lib/services/rankings";

export type ResultsError =
  | "not_found" | "forbidden" | "closed" | "no_scoring" | "invalid" | "not_in_group" | "results_closed" | "room_cancelled" | "nothing_to_publish";

type Fail = { error: ResultsError; message?: string };

interface Owned {
  id: string;
  status: string;
}

async function loadOwned(tournamentId: string, organizerId: string): Promise<Fail | { error?: undefined; t: Owned }> {
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { id: true, organizerId: true, status: true } });
  if (!t) return { error: "not_found" };
  if (t.organizerId !== organizerId) return { error: "forbidden" };
  if (["draft", "cancelled"].includes(t.status)) return { error: "closed" };
  return { t: { id: t.id, status: t.status } };
}

const asScoring = (raw: unknown): Scoring | null => {
  const r = parseScoring(raw);
  return r.ok ? r.value : null;
};

/** The points table in force: the organizer's own, else the game's. */
export async function effectiveScoring(tournamentId: string): Promise<{ scoring: Scoring | null; source: "tournament" | "game" | "none"; note: string | null }> {
  const t = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    select: { scoring: true, game: { select: { name: true, scoringPreset: true, scoringNote: true } } },
  });
  if (!t) return { scoring: null, source: "none", note: null };
  const own = asScoring(t.scoring);
  if (own) return { scoring: own, source: "tournament", note: null };
  const game = asScoring(t.game.scoringPreset) ?? scoringPresetFor(t.game.name)?.scoring ?? null;
  return { scoring: game, source: game ? "game" : "none", note: t.game.scoringNote ?? scoringPresetFor(t.game.name)?.note ?? null };
}

/** Set this tournament's own points table, or pass null to go back to the game's. */
export async function setTournamentScoring(tournamentId: string, organizerId: string, input: unknown): Promise<Fail | { error?: undefined; ok: true }> {
  const own = await loadOwned(tournamentId, organizerId);
  if (own.error) return own;
  if (input === null) {
    await prisma.tournament.update({ where: { id: tournamentId }, data: { scoring: Prisma.DbNull, resultsPublishedAt: null } });
    return { ok: true };
  }
  const parsed = parseScoring(input);
  if (!parsed.ok) return { error: "invalid", message: parsed.message };
  await prisma.tournament.update({ where: { id: tournamentId }, data: { scoring: parsed.value as never, resultsPublishedAt: null } });
  return { ok: true };
}

// ---- saving a match's results ----------------------------------------------------------------------

/** The teams that play a match: approved entries of its group (or of the whole tournament when it has none),
 *  with the players of each (a team's members, or the solo registrant). */
async function teamsOf(tournamentId: string, groupId: string | null) {
  const regs = await prisma.registration.findMany({
    where: { tournamentId, status: "approved", ...(groupId ? { roomId: groupId } : {}) },
    select: { id: true, playerId: true, teamEntry: { select: { members: { select: { playerId: true } } } } },
  });
  return regs.map((r: { id: string; playerId: string | null; teamEntry: { members: { playerId: string }[] } | null }) => ({
    id: r.id,
    playerIds: new Set<string>(r.teamEntry ? r.teamEntry.members.map((m) => m.playerId) : r.playerId ? [r.playerId] : []),
  }));
}

/**
 * Replaces every team's result for one match. A team missing from `rows` simply didn't play it (0 points).
 * Saving results finishes the match: its room details are deleted, since they are no use any more.
 */
export async function saveMatchResults(
  matchRoomId: string,
  organizerId: string,
  rows: { registrationId: string; placement: unknown; kills: unknown; players?: { playerId: unknown; kills: unknown }[] }[],
): Promise<Fail | { error?: undefined; ok: true; saved: number }> {
  const m = await prisma.matchRoom.findUnique({
    where: { id: matchRoomId },
    select: { id: true, tournamentId: true, groupId: true, state: true, group: { select: { resultsFinalizedAt: true } } },
  });
  if (!m) return { error: "not_found" };
  const own = await loadOwned(m.tournamentId, organizerId);
  if (own.error) return own;
  if (m.state === "forfeited") return { error: "room_cancelled" };
  if (m.group?.resultsFinalizedAt) return { error: "results_closed" };
  if (!Array.isArray(rows)) return { error: "invalid", message: "No results were sent." };

  const teams = await teamsOf(m.tournamentId, m.groupId);
  const allowed = new Set(teams.map((t) => t.id));
  if (rows.some((r) => !allowed.has(r.registrationId))) return { error: "not_in_group" };

  // When a team's players' kills were entered, the team's kills are their sum; only players who joined are listed.
  const playerRows: { registrationId: string; playerId: string; kills: number }[] = [];
  const finalRows = rows.map((r) => {
    const list = Array.isArray(r.players) ? r.players : [];
    if (list.length === 0) return r;
    const team = teams.find((t) => t.id === r.registrationId);
    const problem = validatePlayerKills(list, team?.playerIds ?? new Set());
    if (problem) return { ...r, kills: NaN, _problem: problem };
    const typed = list as { playerId: string; kills: number }[];
    for (const p of typed) playerRows.push({ registrationId: r.registrationId, playerId: p.playerId, kills: p.kills });
    return { ...r, kills: sumKills(typed) };
  });
  const playerProblem = (finalRows as { _problem?: string }[]).find((r) => r._problem)?._problem;
  if (playerProblem) return { error: "invalid", message: playerProblem };
  const bad = validateMatchRows(finalRows, teams.length);
  if (bad) return { error: "invalid", message: bad };

  await prisma.$transaction(async (tx) => {
    await tx.matchResult.deleteMany({ where: { matchRoomId } });
    await tx.playerMatchKills.deleteMany({ where: { matchRoomId } });
    if (rows.length > 0) {
      await tx.matchResult.createMany({
        data: finalRows.map((r) => ({ matchRoomId, registrationId: r.registrationId, placement: r.placement as number, kills: r.kills as number })),
      });
      if (playerRows.length > 0) {
        await tx.playerMatchKills.createMany({ data: playerRows.map((p) => ({ matchRoomId, ...p })) });
      }
      if (m.state === "active") {
        await tx.matchRoom.update({
          where: { id: matchRoomId },
          data: { state: "completed", roomId: null, roomPassword: null, credentialsSetAt: null },
        });
      }
    }
    // Published placements are now out of date.
    await tx.tournament.update({ where: { id: m.tournamentId }, data: { resultsPublishedAt: null } });
  });
  return { ok: true, saved: rows.length };
}

// ---- reading the tables ------------------------------------------------------------------------------

export interface TeamInfo {
  name: string;
  logoUrl: string | null;
  /** A club team shows a club logo (or the club placeholder); a solo player shows their photo (or the avatar placeholder). */
  kind: "team" | "solo";
}

export interface ResultsRow extends Standing, TeamInfo {}

export interface ResultsScope {
  /** the group's id, or null for a tournament without groups */
  roomId: string | null;
  label: string;
  /** Matches in the order they were played; `number` is that order (Match 1, 2, ...), `id` is the match room. */
  matches: { id: string; number: number; mapName: string | null; resultCount: number }[];
  rows: ResultsRow[];
}

export interface ResultsView {
  scoring: Scoring | null;
  scopes: ResultsScope[];
  /** Every team of every group ranked together (only when there is more than one group). */
  overall: ResultsScope | null;
  published: boolean;
  hasResults: boolean;
}

/**
 * `forPublic`: a drawn event whose groups aren't announced yet shows nothing, so a table can't give away
 * who is in which group early.
 */
export async function getResultsView(tournamentId: string, opts: { includeEmpty?: boolean; forPublic?: boolean } = {}): Promise<ResultsView> {
  const t = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    select: { startAt: true, resultsPublishedAt: true, tieBreakOrder: true, groupDrawnAt: true, groupsPublishedAt: true },
  });
  const { scoring } = await effectiveScoring(tournamentId);
  const empty: ResultsView = { scoring, scopes: [], overall: null, published: !!t?.resultsPublishedAt, hasResults: false };
  if (!t) return empty;
  if (opts.forPublic && groupsHiddenFromPlayers(t)) return empty;

  const [groups, matchRooms, regs] = await Promise.all([
    prisma.tournamentRoom.findMany({ where: { tournamentId } }),
    prisma.matchRoom.findMany({
      where: { tournamentId },
      orderBy: [{ startAt: "asc" }, { number: "asc" }],
      include: { results: { select: { registrationId: true, placement: true, kills: true } } },
    }),
    prisma.registration.findMany({
      where: { tournamentId, status: "approved" },
      select: {
        id: true, roomId: true,
        teamEntry: { select: { name: true, club: { select: { logoUrl: true } } } },
        player: { select: { user: { select: { displayName: true, avatarUrl: true } } } },
      },
    }),
  ]);
  const info = new Map<string, TeamInfo>(
    regs.map((r) => [
      r.id,
      r.teamEntry
        ? { name: r.teamEntry.name, logoUrl: r.teamEntry.club?.logoUrl ?? null, kind: "team" as const }
        : { name: r.player?.user.displayName ?? "Player", logoUrl: r.player?.user.avatarUrl ?? null, kind: "solo" as const },
    ]),
  );
  const hasResults = matchRooms.some((m) => m.results.length > 0);
  if (!scoring) return { ...empty, hasResults };

  // A tournament with no tie-break order of its own uses the standard one.
  const tie = t.tieBreakOrder.length > 0 ? t.tieBreakOrder : [...DEFAULT_TIE_ORDER];
  const nameOf = (id: string) => (info.get(id)?.name ?? "").toLowerCase();

  const allRows: MatchResultRow[] = [];
  const scopeFor = (groupId: string | null, label: string): ResultsScope | null => {
    // Matches the teams of this scope play, in the order they were played; a cancelled room only counts if it has results.
    const played = matchRooms.filter(
      (m) => (groupId ? m.groupId === groupId || m.groupId === null : m.groupId === null) && (m.state !== "forfeited" || m.results.length > 0),
    );
    const numbered = played.map((m, i) => ({ m, seq: i + 1 }));
    const shown = numbered.filter((x) => opts.includeEmpty || x.m.results.length > 0);
    if (shown.length === 0 && !opts.includeEmpty) return null;
    const teamIds = regs.filter((r) => (groupId ? r.roomId === groupId : true)).map((r) => r.id);
    const results: MatchResultRow[] = numbered.flatMap(({ m, seq }) =>
      m.results.map((r) => ({ registrationId: r.registrationId, matchNumber: seq, placement: r.placement, kills: r.kills })),
    );
    allRows.push(...results.filter((r) => teamIds.includes(r.registrationId)));
    const rows = buildStandings(scoring, teamIds, results, nameOf, tie).map((s) => ({ ...s, ...(info.get(s.registrationId) as TeamInfo) }));
    return {
      roomId: groupId,
      label,
      matches: shown.map(({ m, seq }) => ({ id: m.id, number: seq, mapName: m.mapName, resultCount: m.results.length })),
      rows,
    };
  };

  const scopes: ResultsScope[] = [];
  if (groups.length === 0) {
    const s = scopeFor(null, "Results");
    if (s) scopes.push(s);
  } else {
    for (const g of inPlayOrder(groups, t.startAt)) {
      const s = scopeFor(g.id, roomLabel(g));
      if (s) scopes.push(s);
    }
  }

  // All groups together: only teams that played, ranked on their total points.
  let overall: ResultsScope | null = null;
  if (groups.length > 1 && scopes.length > 0) {
    const ids = [...new Set(allRows.map((r) => r.registrationId))].filter((id) => info.has(id));
    const rows = buildStandings(scoring, ids, allRows, nameOf, tie).map((s) => ({ ...s, ...(info.get(s.registrationId) as TeamInfo) }));
    overall = { roomId: null, label: "All groups", matches: [], rows };
  }
  return { scoring, scopes, overall, published: !!t.resultsPublishedAt, hasResults };
}

/** One group's standings (best first), for qualification. Null when there is no points table yet. */
export async function getGroupStandings(tournamentId: string, groupId: string): Promise<ResultsRow[] | null> {
  const view = await getResultsView(tournamentId, { includeEmpty: true });
  if (!view.scoring) return null;
  return view.scopes.find((s) => s.roomId === groupId)?.rows ?? [];
}

// ---- publishing --------------------------------------------------------------------------------------

/** Copy the overall rank and total points onto each team's entry, which prizes, payouts and ratings read. */
export async function publishResults(tournamentId: string, organizerId: string): Promise<Fail | { error?: undefined; ok: true; teams: number }> {
  const own = await loadOwned(tournamentId, organizerId);
  if (own.error) return own;
  const view = await getResultsView(tournamentId);
  const table = view.overall ?? view.scopes[0] ?? null;
  if (!table || table.rows.length === 0 || !view.hasResults) return { error: "nothing_to_publish" };
  await prisma.$transaction([
    ...table.rows.map((r) => prisma.registration.update({ where: { id: r.registrationId }, data: { placement: r.rank, points: r.totalPoints } })),
    prisma.tournament.update({ where: { id: tournamentId }, data: { resultsPublishedAt: new Date() } }),
  ]);
  return { ok: true, teams: table.rows.length };
}

export interface AdminPlayer {
  playerId: string;
  /** the platform name (a minor's real name is never used) */
  name: string;
  inGameName: string | null;
}

export interface AdminTeam {
  registrationId: string;
  name: string;
  roomId: string | null;
  players: AdminPlayer[];
}

/** The organizer's working view: every match, including ones with no results yet. */
export async function getResultsAdminView(
  tournamentId: string,
  organizerId: string,
): Promise<
  | Fail
  | {
      error?: undefined;
      view: ResultsView;
      teams: AdminTeam[];
      groups: { id: string; label: string; closed: boolean }[];
      /** kills of each player who joined each match: matchRoomId -> playerId -> kills */
      playerKills: Record<string, Record<string, number>>;
    }
> {
  const own = await loadOwned(tournamentId, organizerId);
  if (own.error) return own;
  const [view, regs, groups, kills] = await Promise.all([
    getResultsView(tournamentId, { includeEmpty: true }),
    prisma.registration.findMany({
      where: { tournamentId, status: "approved" },
      select: {
        id: true, roomId: true, inGameName: true,
        teamEntry: {
          select: { name: true, members: { select: { inGameName: true, player: { select: { id: true, username: true, birthDate: true, user: { select: { displayName: true } } } } } } },
        },
        player: { select: { id: true, username: true, birthDate: true, user: { select: { displayName: true } } } },
      },
    }),
    prisma.tournamentRoom.findMany({ where: { tournamentId }, orderBy: { number: "asc" } }),
    prisma.playerMatchKills.findMany({ where: { matchRoom: { tournamentId } }, select: { matchRoomId: true, playerId: true, kills: true } }),
  ]);
  const playerKills: Record<string, Record<string, number>> = {};
  for (const k of kills as { matchRoomId: string; playerId: string; kills: number }[]) {
    (playerKills[k.matchRoomId] ??= {})[k.playerId] = k.kills;
  }
  type P = { id: string; username: string | null; birthDate: Date | null; user: { displayName: string } };
  const asPlayer = (p: P, ign: string | null): AdminPlayer => ({ playerId: p.id, name: publicName(p), inGameName: ign });
  return {
    view,
    teams: regs.map((r: { id: string; roomId: string | null; inGameName: string | null; teamEntry: { name: string; members: { inGameName: string | null; player: P }[] } | null; player: P | null }) => ({
      registrationId: r.id,
      name: r.teamEntry?.name ?? r.player?.user.displayName ?? "Player",
      roomId: r.roomId,
      players: r.teamEntry ? r.teamEntry.members.map((m) => asPlayer(m.player, m.inGameName)) : r.player ? [asPlayer(r.player, r.inGameName)] : [],
    })),
    groups: groups.map((g) => ({ id: g.id, label: roomLabel(g), closed: g.resultsFinalizedAt !== null })),
    playerKills,
  };
}
