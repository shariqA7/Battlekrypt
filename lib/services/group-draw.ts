// The organizer's group draw: teams register into one pool, the organizer splits the approved ones into
// groups, checks the result (and may move a team by hand), then announces it. Until it is announced, a
// drawn event keeps every team's group hidden from players (see groupsHiddenFromPlayers).
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { notifyMany } from "@/lib/services/notifications";
import { entryUserIds, lockSeats, refreshSeats } from "@/lib/services/rooms";
import { publicName } from "@/lib/services/rankings";
import { drawIntoGroups, groupName, groupPlanError } from "@/lib/group-draw";
import { roomLabel } from "@/lib/rooms";
import { groupQualificationView, isEliminated, qualificationTargetStage } from "@/lib/qualification";

export type DrawError =
  | "not_found"
  | "closed"
  | "already_published"
  | "not_published"
  | "no_entries"
  | "invalid"
  | "not_enough_seats"
  | "no_groups"
  | "unassigned";

export interface Fail {
  error: DrawError;
  message?: string;
}

const entrySelect = {
  id: true,
  status: true,
  roomId: true,
  teamEntry: { select: { name: true, club: { select: { logoUrl: true } } } },
  player: { select: { username: true, birthDate: true, user: { select: { displayName: true } } } },
} as const;

type EntryRow = {
  id: string;
  status: string;
  roomId: string | null;
  teamEntry: { name: string; club: { logoUrl: string | null } | null } | null;
  player: { username: string | null; birthDate: Date | null; user: { displayName: string } } | null;
};

const entryName = (e: EntryRow) => e.teamEntry?.name ?? (e.player ? publicName(e.player) : "Entry");
const entryLogo = (e: EntryRow) => e.teamEntry?.club?.logoUrl ?? null;

async function ownedTournament(organizerId: string, tournamentId: string) {
  return prisma.tournament.findFirst({
    where: { id: tournamentId, organizerId },
    select: {
      id: true, slug: true, name: true, status: true, maxTeams: true,
      groupsAnnounceAt: true, groupDrawnAt: true, groupDrawSeed: true, groupsPublishedAt: true,
    },
  });
}

const isClosed = (status: string) => status === "completed" || status === "cancelled";

export interface DrawMember { registrationId: string; name: string; status: string }
export interface DrawGroupView { id: string; label: string; capacity: number; startAt: string | null; members: DrawMember[] }

export type DrawState =
  | Fail
  | {
      error?: undefined;
      data: {
        status: string;
        groupsAnnounceAt: string | null;
        groupDrawnAt: string | null;
        groupDrawSeed: string | null;
        groupsPublishedAt: string | null;
        approved: number;
        pending: number;
        waitlisted: number;
        /** approved entries that are in no group yet */
        unassigned: DrawMember[];
        groups: DrawGroupView[];
      };
    };

export async function getGroupDrawState(organizerId: string, tournamentId: string): Promise<DrawState> {
  const t = await ownedTournament(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  const [groups, entries] = await Promise.all([
    prisma.tournamentRoom.findMany({ where: { tournamentId }, orderBy: { number: "asc" } }),
    prisma.registration.findMany({
      where: { tournamentId, status: { in: ["approved", "pending", "waitlisted"] } },
      select: entrySelect,
      orderBy: { registeredAt: "asc" },
    }),
  ]);
  const rows = entries as EntryRow[];
  const member = (e: EntryRow): DrawMember => ({ registrationId: e.id, name: entryName(e), status: e.status });
  return {
    data: {
      status: t.status,
      groupsAnnounceAt: t.groupsAnnounceAt?.toISOString() ?? null,
      groupDrawnAt: t.groupDrawnAt?.toISOString() ?? null,
      groupDrawSeed: t.groupDrawSeed,
      groupsPublishedAt: t.groupsPublishedAt?.toISOString() ?? null,
      approved: rows.filter((e) => e.status === "approved").length,
      pending: rows.filter((e) => e.status === "pending").length,
      waitlisted: rows.filter((e) => e.status === "waitlisted").length,
      unassigned: rows.filter((e) => e.status === "approved" && !e.roomId).map(member),
      groups: groups.map((g) => ({
        id: g.id,
        label: roomLabel(g),
        capacity: g.capacity,
        startAt: g.startAt?.toISOString() ?? null,
        members: rows.filter((e) => e.roomId === g.id && e.status !== "waitlisted").map(member),
      })),
    },
  };
}

export type DrawResult =
  | Fail
  | { error?: undefined; groups: number; teams: number; sizes: number[]; seed: string };

/**
 * Splits every APPROVED entry into groups. With no groups yet it makes them (count x capacity); with
 * groups already there it reshuffles the teams into those, keeping each group's rooms. Entries still
 * pending payment are not in the draw: approve or reject them first. Runs under the tournament's seat
 * lock, so a registration landing mid-draw can't be seated twice.
 */
export async function drawGroups(
  organizerId: string,
  tournamentId: string,
  input: { groupCount?: unknown; capacity?: unknown }
): Promise<DrawResult> {
  const t = await ownedTournament(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  if (isClosed(t.status)) return { error: "closed" };
  if (t.groupsPublishedAt) {
    return { error: "already_published", message: "The groups are already announced. Hide them first to draw again." };
  }

  const seed = randomUUID();
  const result = await prisma.$transaction(async (tx): Promise<DrawResult> => {
    await lockSeats(tx, tournamentId);

    const approved = await tx.registration.findMany({ where: { tournamentId, status: "approved" }, select: { id: true } });
    if (approved.length === 0) return { error: "no_entries", message: "No approved entries to draw yet." };

    let groups = await tx.tournamentRoom.findMany({ where: { tournamentId }, orderBy: { number: "asc" } });
    if (groups.length === 0) {
      const bad = groupPlanError(approved.length, input.groupCount, input.capacity);
      if (bad) return { error: "invalid", message: bad };
      const count = input.groupCount as number;
      const capacity = input.capacity as number;
      await tx.tournamentRoom.createMany({
        data: Array.from({ length: count }, (_, i) => ({ tournamentId, number: i + 1, name: groupName(i), capacity })),
      });
      // maxTeams is the total of every group's seats once a tournament has groups.
      await tx.tournament.update({ where: { id: tournamentId }, data: { maxTeams: count * capacity, teamsPerRoom: capacity } });
      groups = await tx.tournamentRoom.findMany({ where: { tournamentId }, orderBy: { number: "asc" } });
    }

    // Seats already held by entries that are NOT being drawn (pending ones placed first-come) stay theirs.
    const held = await tx.registration.groupBy({
      by: ["roomId"],
      where: { tournamentId, status: "pending", roomId: { not: null } },
      _count: { _all: true },
    });
    const reserved = new Map<string | null, number>(held.map((h) => [h.roomId, h._count._all] as [string | null, number]));
    const free = groups.map((g) => ({ id: g.id, capacity: Math.max(0, g.capacity - (reserved.get(g.id) ?? 0)) }));
    const seats = free.reduce((s, g) => s + g.capacity, 0);
    if (seats < approved.length) {
      return {
        error: "not_enough_seats",
        message: `The groups have ${seats} free seats for ${approved.length} approved teams. Make the groups bigger first.`,
      };
    }

    const draw = drawIntoGroups(approved.map((a) => a.id), free, seed);
    for (const g of groups) {
      const ids = [...draw.assignments].filter(([, gid]) => gid === g.id).map(([id]) => id);
      if (ids.length) await tx.registration.updateMany({ where: { id: { in: ids } }, data: { roomId: g.id } });
    }
    await tx.tournament.update({ where: { id: tournamentId }, data: { groupDrawnAt: new Date(), groupDrawSeed: seed } });
    return { groups: groups.length, teams: approved.length, sizes: groups.map((g) => draw.sizes.get(g.id) ?? 0), seed };
  });
  if (result.error) return result;
  await refreshSeats(tournamentId); // seat counts changed: let the waiting list move
  return result;
}

/** The date shown publicly as "groups announced on ..." (null removes it). */
export async function setGroupsAnnounceAt(organizerId: string, tournamentId: string, at: Date | null): Promise<Fail | { error?: undefined; ok: true }> {
  const t = await ownedTournament(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  if (isClosed(t.status)) return { error: "closed" };
  await prisma.tournament.update({ where: { id: tournamentId }, data: { groupsAnnounceAt: at } });
  return { ok: true };
}

/** Announces the groups: players can now see their group and its rooms, and everyone is told. */
export async function publishGroups(organizerId: string, tournamentId: string): Promise<Fail | { error?: undefined; notified: number }> {
  const t = await ownedTournament(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  if (isClosed(t.status)) return { error: "closed" };
  if (t.groupsPublishedAt) return { error: "already_published" };

  const groups = await prisma.tournamentRoom.findMany({ where: { tournamentId }, orderBy: { number: "asc" } });
  if (groups.length === 0) return { error: "no_groups", message: "Draw the groups first." };
  const approved = (await prisma.registration.findMany({
    where: { tournamentId, status: "approved" },
    select: { id: true, roomId: true },
  }));
  const loose = approved.filter((a) => !a.roomId).length;
  if (loose > 0) {
    return { error: "unassigned", message: `${loose} approved team${loose === 1 ? " is" : "s are"} not in a group yet. Draw again or move them.` };
  }

  const now = new Date();
  await prisma.tournament.update({
    where: { id: tournamentId },
    data: { groupsPublishedAt: now, groupDrawnAt: t.groupDrawnAt ?? now },
  });

  let notified = 0;
  try {
    for (const g of groups) {
      const ids = approved.filter((a) => a.roomId === g.id).map((a) => a.id);
      if (ids.length === 0) continue;
      const users = [...new Set([...(await entryUserIds(ids)).values()].flat())];
      notified += users.length;
      await notifyMany(users, {
        type: "groups_announced",
        title: `Groups announced for ${t.name}`,
        body: `You're in ${roomLabel(g)}. Open the tournament page to see your rooms.`,
        href: `/tournaments/${t.slug}`,
      });
    }
  } catch (e) {
    console.error("publishGroups: notifying failed", e);
  }
  return { notified };
}

/** Hides the groups from players again (for a mistake spotted after announcing). */
export async function unpublishGroups(organizerId: string, tournamentId: string): Promise<Fail | { error?: undefined; ok: true }> {
  const t = await ownedTournament(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  if (isClosed(t.status) || t.status === "in_progress") {
    return { error: "closed", message: "The tournament has started, so the groups can't be hidden again." };
  }
  if (!t.groupsPublishedAt) return { error: "not_published" };
  await prisma.tournament.update({ where: { id: tournamentId }, data: { groupsPublishedAt: null } });
  return { ok: true };
}

export interface PublicTeam {
  name: string;
  logoUrl: string | null;
  /** advanced into the stage the groups feed */
  qualified: boolean;
  /** the group's results are closed and the team didn't advance */
  eliminated: boolean;
}

export interface PublicQualificationGroup {
  id: string;
  label: string;
  status: "qualified" | "pending";
  placeholders: number;
  qualified: { name: string; logoUrl: string | null }[];
}

export interface PublicGroups {
  published: boolean;
  announceAt: string | null;
  groups: { id: string; label: string; finalized: boolean; teams: PublicTeam[] }[];
  /** who went through to the next stage, group by group (null when there is no such stage) */
  qualification: { stageName: string; slots: number | null; groups: PublicQualificationGroup[] } | null;
}

/** What anyone may see: once announced, each group and its teams. Before that, only the planned date. */
export async function getPublicGroups(tournamentId: string): Promise<PublicGroups | null> {
  const t = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    select: { groupsAnnounceAt: true, groupsPublishedAt: true },
  });
  if (!t) return null;
  const base = { announceAt: t.groupsAnnounceAt?.toISOString() ?? null };
  if (!t.groupsPublishedAt) return { published: false, ...base, groups: [], qualification: null };

  const [groups, entries, stages] = await Promise.all([
    prisma.tournamentRoom.findMany({ where: { tournamentId }, orderBy: { number: "asc" } }),
    prisma.registration.findMany({ where: { tournamentId, status: "approved", roomId: { not: null } }, select: entrySelect }),
    prisma.stage.findMany({ where: { tournamentId }, select: { id: true, name: true, order: true, restricted: true, advanceTopPerGroup: true } }),
  ]);
  const rows = entries as EntryRow[];

  // The stage the groups feed, and which entries already advanced into it.
  const target = qualificationTargetStage(stages);
  const through = new Set(
    target
      ? (await prisma.stageEntry.findMany({ where: { stageId: target.id }, select: { registrationId: true } })).map((s) => s.registrationId)
      : []
  );

  const outGroups = groups.map((g) => {
    const finalized = g.resultsFinalizedAt !== null;
    const members = rows.filter((e) => e.roomId === g.id);
    const teams: PublicTeam[] = members
      .map((e) => {
        const qualified = through.has(e.id);
        return {
          name: entryName(e),
          logoUrl: entryLogo(e),
          qualified,
          eliminated: isEliminated({ groupFinalized: finalized, hasTargetStage: !!target, teamQualified: qualified }),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    return { id: g.id, label: roomLabel(g), finalized, teams };
  });

  const qualification = target
    ? {
        stageName: target.name,
        slots: target.advanceTopPerGroup,
        groups: outGroups.map((g): PublicQualificationGroup => {
          const qualified = g.teams.filter((x) => x.qualified).map((x) => ({ name: x.name, logoUrl: x.logoUrl }));
          const view = groupQualificationView({ finalized: g.finalized, qualified: qualified.length, slots: target.advanceTopPerGroup });
          return { id: g.id, label: g.label, status: view.status, placeholders: view.placeholders, qualified };
        }),
      }
    : null;

  return { published: true, ...base, groups: outGroups, qualification };
}
