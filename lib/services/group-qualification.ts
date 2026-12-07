// The organizer's side of qualification: how many teams of each group go through to the next stage, the
// tie-break order, and closing a group's results. Advancing teams from results arrives with the results
// table; until then the organizer advances the qualified teams in the stage panel and closes the group.
import { prisma } from "@/lib/prisma";
import { parseTieBreakOrder, parseTopPerGroup, qualificationTargetStage } from "@/lib/qualification";
import { roomLabel } from "@/lib/rooms";

export type QualError = "not_found" | "closed" | "no_target_stage" | "validation_error" | "not_announced" | "group_not_found";

export interface Fail {
  error: QualError;
  message?: string;
}

const isClosed = (status: string) => status === "completed" || status === "cancelled";

async function owned(organizerId: string, tournamentId: string) {
  return prisma.tournament.findFirst({
    where: { id: tournamentId, organizerId },
    select: { id: true, status: true, groupsPublishedAt: true, tieBreakOrder: true },
  });
}

export interface QualificationSettings {
  target: { id: string; name: string; advanceTopPerGroup: number | null } | null;
  tieBreakOrder: string[];
  groupsAnnounced: boolean;
  closed: boolean;
  groups: { id: string; label: string; finalized: boolean; teams: number; qualified: number }[];
}

export type SettingsResult = Fail | { error?: undefined; data: QualificationSettings };

export async function getQualificationSettings(organizerId: string, tournamentId: string): Promise<SettingsResult> {
  const t = await owned(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  const [stages, groups] = await Promise.all([
    prisma.stage.findMany({ where: { tournamentId }, select: { id: true, name: true, order: true, restricted: true, advanceTopPerGroup: true } }),
    prisma.tournamentRoom.findMany({ where: { tournamentId }, orderBy: { number: "asc" } }),
  ]);
  const target = qualificationTargetStage(stages);
  const [entries, through] = await Promise.all([
    prisma.registration.findMany({ where: { tournamentId, status: "approved", roomId: { not: null } }, select: { id: true, roomId: true } }),
    target ? prisma.stageEntry.findMany({ where: { stageId: target.id }, select: { registrationId: true } }) : Promise.resolve([]),
  ]);
  const throughIds = new Set(through.map((s) => s.registrationId));
  return {
    data: {
      target: target ? { id: target.id, name: target.name, advanceTopPerGroup: target.advanceTopPerGroup } : null,
      tieBreakOrder: t.tieBreakOrder,
      groupsAnnounced: t.groupsPublishedAt !== null,
      closed: isClosed(t.status),
      groups: groups.map((g) => {
        const members = entries.filter((e) => e.roomId === g.id);
        return {
          id: g.id,
          label: roomLabel(g),
          finalized: g.resultsFinalizedAt !== null,
          teams: members.length,
          qualified: members.filter((m) => throughIds.has(m.id)).length,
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
    const stages = await prisma.stage.findMany({ where: { tournamentId }, select: { id: true, order: true, restricted: true } });
    const target = qualificationTargetStage(stages);
    if (!target) {
      return { error: "no_target_stage", message: "Add a restricted stage after the group stage first. Only restricted stages take advanced teams." };
    }
    await prisma.stage.update({ where: { id: target.id }, data: { advanceTopPerGroup: n } });
  }
  if (input.tieBreakOrder !== undefined) {
    const order = parseTieBreakOrder(input.tieBreakOrder);
    if (!order) return { error: "validation_error", message: "That tie-break order isn't valid." };
    await prisma.tournament.update({ where: { id: tournamentId }, data: { tieBreakOrder: order } });
  }
  return { ok: true };
}

/** Closes (or reopens) a group's results. Players see "qualification pending" until it is closed. */
export async function setGroupFinalized(
  organizerId: string,
  tournamentId: string,
  groupId: string,
  finalized: boolean
): Promise<Fail | { error?: undefined; ok: true }> {
  const t = await owned(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  if (isClosed(t.status)) return { error: "closed" };
  if (!t.groupsPublishedAt) return { error: "not_announced", message: "Announce the groups first." };
  const group = await prisma.tournamentRoom.findFirst({ where: { id: groupId, tournamentId }, select: { id: true } });
  if (!group) return { error: "group_not_found" };
  await prisma.tournamentRoom.update({ where: { id: groupId }, data: { resultsFinalizedAt: finalized ? new Date() : null } });
  return { ok: true };
}
