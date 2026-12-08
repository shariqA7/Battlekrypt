// The organizer's side of qualification: how many teams of each group go through to the next stage, the
// tie-break order, closing a group's results (which advances its top N from the standings), and promoting
// the next team when a qualified one is disqualified.
import { prisma } from "@/lib/prisma";
import { nextInLine, parseTieBreakOrder, parseTopPerGroup, pickQualifiers, qualificationTargetStage } from "@/lib/qualification";
import { roomLabel } from "@/lib/rooms";
import { getGroupStandings, getResultsView } from "@/lib/services/match-results";
import { advanceToStage } from "@/lib/services/stages";

export type QualError =
  | "not_found" | "closed" | "no_target_stage" | "validation_error" | "not_announced" | "group_not_found"
  | "no_results" | "tie_at_cut" | "not_closed" | "nothing_to_promote";

export interface TeamRef {
  registrationId: string;
  name: string;
}

export interface Fail {
  error: QualError;
  message?: string;
  /** tie_at_cut: teams level across the cut line, and how many of them go through */
  tie?: { teams: TeamRef[]; slots: number };
  /** nothing_to_promote / tie_at_cut on promote: the teams to choose from */
  candidates?: TeamRef[];
}

const isClosed = (status: string) => status === "completed" || status === "cancelled";

async function owned(organizerId: string, tournamentId: string) {
  return prisma.tournament.findFirst({
    where: { id: tournamentId, organizerId },
    select: { id: true, status: true, groupsPublishedAt: true, tieBreakOrder: true },
  });
}

interface TargetStage {
  id: string;
  name: string;
  order: number;
  restricted: boolean;
  advanceTopPerGroup: number | null;
}

async function targetStage(tournamentId: string): Promise<TargetStage | null> {
  const stages: TargetStage[] = await prisma.stage.findMany({
    where: { tournamentId },
    select: { id: true, name: true, order: true, restricted: true, advanceTopPerGroup: true },
  });
  return qualificationTargetStage(stages);
}

export interface QualificationSettings {
  target: { id: string; name: string; advanceTopPerGroup: number | null } | null;
  tieBreakOrder: string[];
  groupsAnnounced: boolean;
  closed: boolean;
  groups: {
    id: string;
    label: string;
    finalized: boolean;
    teams: number;
    qualified: number;
    /** after the results are closed: who would come next if a qualified team drops out (several if level) */
    next: TeamRef[];
  }[];
}

export type SettingsResult = Fail | { error?: undefined; data: QualificationSettings };

export async function getQualificationSettings(organizerId: string, tournamentId: string): Promise<SettingsResult> {
  const t = await owned(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  const [target, groups] = await Promise.all([
    targetStage(tournamentId),
    prisma.tournamentRoom.findMany({ where: { tournamentId }, orderBy: { number: "asc" } }),
  ]);
  const [entries, through, view] = await Promise.all([
    prisma.registration.findMany({ where: { tournamentId, status: "approved", roomId: { not: null } }, select: { id: true, roomId: true } }),
    target ? prisma.stageEntry.findMany({ where: { stageId: target.id }, select: { registrationId: true } }) : Promise.resolve([]),
    getResultsView(tournamentId, { includeEmpty: true }),
  ]);
  const throughIds = new Set<string>(through.map((s: { registrationId: string }) => s.registrationId));
  return {
    data: {
      target: target ? { id: target.id, name: target.name, advanceTopPerGroup: target.advanceTopPerGroup } : null,
      tieBreakOrder: t.tieBreakOrder,
      groupsAnnounced: t.groupsPublishedAt !== null,
      closed: isClosed(t.status),
      groups: groups.map((g) => {
        const members = entries.filter((e) => e.roomId === g.id);
        const finalized = g.resultsFinalizedAt !== null;
        const rows = view.scopes.find((s) => s.roomId === g.id)?.rows ?? [];
        const nextIds = finalized && target ? nextInLine(rows, throughIds) : [];
        return {
          id: g.id,
          label: roomLabel(g),
          finalized,
          teams: members.length,
          qualified: members.filter((m) => throughIds.has(m.id)).length,
          next: nextIds.map((id) => ({ registrationId: id, name: rows.find((r) => r.registrationId === id)?.name ?? "Team" })),
        };
      }),
    },
  };
}

export async function saveQualificationSettings(
  organizerId: string,
  tournamentId: string,
  input: { advanceTopPerGroup?: unknown; tieBreakOrder?: unknown }
): Promise<Fail | { error?: undefined; ok: true }> {
  const t = await owned(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  if (isClosed(t.status)) return { error: "closed" };

  if (input.advanceTopPerGroup !== undefined) {
    const n = parseTopPerGroup(input.advanceTopPerGroup);
    if (n === "bad") return { error: "validation_error", message: "Enter a whole number from 1 to 50, or leave it empty to advance teams by hand." };
    const target = await targetStage(tournamentId);
    if (!target) {
      return { error: "no_target_stage", message: "Add a restricted stage after the group stage first. Only restricted stages take advanced teams." };
    }
    await prisma.stage.update({ where: { id: target.id }, data: { advanceTopPerGroup: n } });
  }
  if (input.tieBreakOrder !== undefined) {
    const order = parseTieBreakOrder(input.tieBreakOrder);
    if (!order) return { error: "validation_error", message: "That tie-break order isn't valid." };
    // Changing the order can change who is ahead, so published placements are out of date.
    await prisma.tournament.update({ where: { id: tournamentId }, data: { tieBreakOrder: order, resultsPublishedAt: null } });
  }
  return { ok: true };
}

export type FinalizeResult = Fail | { error?: undefined; ok: true; mode: "manual" | "auto" | "reopened"; advanced: number };

/**
 * Closes (or reopens) a group's results. With "teams from each group that go through" set, closing takes
 * the group's top N from the standings (using the tie-break order) and advances them to the next stage.
 * If teams level on every tie-break straddle the cut, nothing is advanced: the organizer picks among them
 * (`resolveTie`), typically after a tie-break match. With no N set, closing only marks the group final.
 */
export async function setGroupFinalized(
  organizerId: string,
  tournamentId: string,
  groupId: string,
  finalized: boolean,
  opts: { resolveTie?: string[] } = {}
): Promise<FinalizeResult> {
  const t = await owned(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  if (isClosed(t.status)) return { error: "closed" };
  if (!t.groupsPublishedAt) return { error: "not_announced", message: "Announce the groups first." };
  const group = await prisma.tournamentRoom.findFirst({ where: { id: groupId, tournamentId }, select: { id: true } });
  if (!group) return { error: "group_not_found" };

  if (!finalized) {
    // Teams already advanced stay in the next stage; remove them there by hand if a result changes.
    await prisma.tournamentRoom.update({ where: { id: groupId }, data: { resultsFinalizedAt: null } });
    return { ok: true, mode: "reopened", advanced: 0 };
  }

  const target = await targetStage(tournamentId);
  const slots = target?.advanceTopPerGroup ?? null;
  if (!target || slots === null) {
    await prisma.tournamentRoom.update({ where: { id: groupId }, data: { resultsFinalizedAt: new Date() } });
    return { ok: true, mode: "manual", advanced: 0 };
  }

  const standings = await getGroupStandings(tournamentId, groupId);
  if (!standings || standings.every((r) => r.played === 0)) {
    return {
      error: "no_results",
      message: "Enter this group's match results first (and make sure the game has a points system), or clear the number of teams that go through to advance by hand.",
    };
  }
  const pick = pickQualifiers(standings, slots);
  let qualified = pick.qualified;
  if (pick.tied.length > 0) {
    const chosen = opts.resolveTie;
    const valid = chosen && chosen.length === pick.slots && new Set(chosen).size === chosen.length && chosen.every((id) => pick.tied.includes(id));
    if (!valid) {
      const name = (id: string) => standings.find((r) => r.registrationId === id)?.name ?? "Team";
      return {
        error: "tie_at_cut",
        message: `${pick.tied.length} teams are level on every tie-break and ${pick.slots} of them can go through. Play a tie-break match and enter it as a room, or choose.`,
        tie: { teams: pick.tied.map((id) => ({ registrationId: id, name: name(id) })), slots: pick.slots },
      };
    }
    qualified = [...pick.qualified, ...chosen];
  }

  const advanced = await advanceToStage(target.id, organizerId, { registrationIds: qualified });
  if ("error" in advanced && advanced.error) return { error: "validation_error", message: advanced.message ?? "Couldn't advance the teams." };
  await prisma.tournamentRoom.update({ where: { id: groupId }, data: { resultsFinalizedAt: new Date() } });
  return { ok: true, mode: "auto", advanced: "data" in advanced && advanced.data ? advanced.data.added : qualified.length };
}

/**
 * After a qualified team is disqualified (or drops out), advances the next team in the group's standings.
 * Teams level for that place are offered to the organizer instead of being picked.
 */
export async function promoteNextTeam(
  organizerId: string,
  tournamentId: string,
  groupId: string,
  opts: { registrationId?: string } = {}
): Promise<Fail | { error?: undefined; ok: true; promoted: TeamRef }> {
  const t = await owned(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  if (isClosed(t.status)) return { error: "closed" };
  const group = await prisma.tournamentRoom.findFirst({ where: { id: groupId, tournamentId }, select: { id: true, resultsFinalizedAt: true } });
  if (!group) return { error: "group_not_found" };
  if (!group.resultsFinalizedAt) return { error: "not_closed", message: "Close this group's results first." };
  const target = await targetStage(tournamentId);
  if (!target) return { error: "no_target_stage" };

  const standings = await getGroupStandings(tournamentId, groupId);
  if (!standings) return { error: "no_results" };
  const through = new Set<string>(
    (await prisma.stageEntry.findMany({ where: { stageId: target.id }, select: { registrationId: true } })).map((s: { registrationId: string }) => s.registrationId)
  );
  const ids = nextInLine(standings, through);
  const ref = (id: string): TeamRef => ({ registrationId: id, name: standings.find((r) => r.registrationId === id)?.name ?? "Team" });
  if (ids.length === 0) return { error: "nothing_to_promote", message: "Every team that played is already through." };

  let pickId = ids[0];
  if (ids.length > 1) {
    if (!opts.registrationId || !ids.includes(opts.registrationId)) {
      return { error: "tie_at_cut", message: "Several teams are level for the next place. Choose one.", candidates: ids.map(ref) };
    }
    pickId = opts.registrationId;
  }
  const res = await advanceToStage(target.id, organizerId, { registrationIds: [pickId] });
  if ("error" in res && res.error) return { error: "validation_error", message: res.message ?? "Couldn't advance that team." };
  return { ok: true, promoted: ref(pickId) };
}
