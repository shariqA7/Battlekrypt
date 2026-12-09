// The top-fraggers list and the in-game names behind it. Kills per player per match are saved with the
// match results; the organizer chooses when the list goes public (hidden, after each group's results are
// closed, or after the tournament or session ends). Public lists show the in-game name, falling back to the
// platform name (which never reveals a minor's real name).
import { prisma } from "@/lib/prisma";
import { roomLabel } from "@/lib/rooms";
import { groupsHiddenFromPlayers } from "@/lib/group-draw";
import { publicName } from "@/lib/services/rankings";
import {
  buildFraggers, cleanInGameName, duplicateIgns, fraggersVisible, parseFraggersVisibility, FRAGGERS_TOP,
  type FraggersVisibility, type PlayerKillRow,
} from "@/lib/fraggers";

export type FraggersError = "not_found" | "closed" | "invalid" | "not_in_tournament" | "duplicate_names";

export interface Fail {
  error: FraggersError;
  message?: string;
}

export interface FraggerView {
  rank: number;
  name: string;
  teamName: string;
  logoUrl: string | null;
  kind: "team" | "solo";
  kills: number;
  matches: number;
  bestMatch: number;
}

export interface FraggerList {
  /** the group's id, or null for the whole tournament */
  groupId: string | null;
  label: string;
  /** whether the public may see it yet (always computed, so the organizer can preview) */
  visible: boolean;
  fraggers: FraggerView[];
}

export interface FraggersData {
  mode: FraggersVisibility;
  lists: FraggerList[];
}

type Person = {
  id: string;
  username: string | null;
  birthDate: Date | null;
  user: { displayName: string };
};

async function owned(organizerId: string, tournamentId: string) {
  return prisma.tournament.findFirst({ where: { id: tournamentId, organizerId }, select: { id: true, status: true } });
}

/**
 * The lists for a tournament. `forPublic` drops lists that aren't visible yet (and everything while a drawn
 * event's groups are still hidden); the organizer's preview keeps them with `visible: false`.
 */
export async function getFraggers(tournamentId: string, opts: { forPublic?: boolean } = {}): Promise<FraggersData> {
  const t = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    select: { status: true, fraggersVisibility: true, groupDrawnAt: true, groupsPublishedAt: true },
  });
  const mode = parseFraggersVisibility(t?.fraggersVisibility) ?? "hidden";
  const none: FraggersData = { mode, lists: [] };
  if (!t || (opts.forPublic && (mode === "hidden" || groupsHiddenFromPlayers(t)))) return none;

  const [groups, killRows, regs] = await Promise.all([
    prisma.tournamentRoom.findMany({ where: { tournamentId }, orderBy: { number: "asc" } }),
    prisma.playerMatchKills.findMany({
      where: { matchRoom: { tournamentId } },
      select: { playerId: true, registrationId: true, matchRoomId: true, kills: true },
    }),
    prisma.registration.findMany({
      where: { tournamentId },
      select: {
        id: true, roomId: true, inGameName: true,
        teamEntry: {
          select: { name: true, club: { select: { logoUrl: true } }, members: { select: { inGameName: true, player: { select: { id: true, username: true, birthDate: true, user: { select: { displayName: true } } } } } } },
        },
        player: { select: { id: true, username: true, birthDate: true, user: { select: { displayName: true, avatarUrl: true } } } },
      },
    }),
  ]);
  if (killRows.length === 0) return none;

  // Who is who: player -> display name, team.
  const people = new Map<string, { name: string; teamName: string; logoUrl: string | null; kind: "team" | "solo"; roomId: string | null }>();
  type Reg = {
    id: string; roomId: string | null; inGameName: string | null;
    teamEntry: { name: string; club: { logoUrl: string | null } | null; members: { inGameName: string | null; player: Person }[] } | null;
    player: (Person & { user: { displayName: string; avatarUrl?: string | null } }) | null;
  };
  for (const r of regs as Reg[]) {
    if (r.teamEntry) {
      for (const m of r.teamEntry.members) {
        people.set(m.player.id, { name: m.inGameName ?? publicName(m.player), teamName: r.teamEntry.name, logoUrl: r.teamEntry.club?.logoUrl ?? null, kind: "team", roomId: r.roomId });
      }
    } else if (r.player) {
      people.set(r.player.id, { name: r.inGameName ?? publicName(r.player), teamName: r.player.user.displayName, logoUrl: r.player.user.avatarUrl ?? null, kind: "solo", roomId: r.roomId });
    }
  }
  const nameOf = (id: string) => (people.get(id)?.name ?? "").toLowerCase();
  const view = (rows: PlayerKillRow[]): FraggerView[] =>
    buildFraggers(rows, nameOf, FRAGGERS_TOP).flatMap((f) => {
      const p = people.get(f.playerId);
      return p ? [{ rank: f.rank, name: p.name, teamName: p.teamName, logoUrl: p.logoUrl, kind: p.kind, kills: f.kills, matches: f.matches, bestMatch: f.bestMatch }] : [];
    });

  const eventCompleted = t.status === "completed";
  const lists: FraggerList[] = [];
  if (groups.length === 0 || mode === "after_event") {
    lists.push({
      groupId: null,
      label: "Top fraggers",
      visible: fraggersVisible(mode, { eventCompleted, hasGroups: false }),
      fraggers: view(killRows as PlayerKillRow[]),
    });
  } else {
    for (const g of groups) {
      const inGroup = (killRows as PlayerKillRow[]).filter((k) => people.get(k.playerId)?.roomId === g.id);
      if (inGroup.length === 0) continue;
      lists.push({
        groupId: g.id,
        label: `Top fraggers · ${roomLabel(g)}`,
        visible: fraggersVisible(mode, { eventCompleted, hasGroups: true, groupClosed: g.resultsFinalizedAt !== null }),
        fraggers: view(inGroup),
      });
    }
  }
  return { mode, lists: opts.forPublic ? lists.filter((l) => l.visible && l.fraggers.length > 0) : lists };
}

export async function setFraggersVisibility(
  organizerId: string,
  tournamentId: string,
  value: unknown
): Promise<Fail | { error?: undefined; ok: true }> {
  const t = await owned(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  if (t.status === "cancelled") return { error: "closed" };
  const mode = parseFraggersVisibility(value);
  if (!mode) return { error: "invalid", message: "Choose when to show the top fraggers." };
  await prisma.tournament.update({ where: { id: tournamentId }, data: { fraggersVisibility: mode } });
  return { ok: true };
}

/**
 * Saves players' in-game names for a tournament's entries. Two players can't share a name (ignoring case,
 * spaces and symbols): they would be impossible to tell apart in a result.
 */
export async function saveInGameNames(
  organizerId: string,
  tournamentId: string,
  entries: { registrationId: unknown; playerId: unknown; inGameName: unknown }[]
): Promise<Fail | { error?: undefined; ok: true; saved: number }> {
  const t = await owned(organizerId, tournamentId);
  if (!t) return { error: "not_found" };
  if (t.status === "cancelled") return { error: "closed" };
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 500) return { error: "invalid", message: "Send the names to save." };

  const regs = await prisma.registration.findMany({
    where: { tournamentId, status: { in: ["approved", "pending", "waitlisted"] } },
    select: { id: true, playerId: true, inGameName: true, teamEntry: { select: { id: true, members: { select: { id: true, playerId: true, inGameName: true } } } } },
  });
  type R = { id: string; playerId: string | null; inGameName: string | null; teamEntry: { id: string; members: { id: string; playerId: string; inGameName: string | null }[] } | null };
  const byId = new Map<string, R>((regs as R[]).map((r) => [r.id, r]));

  // The names as they would be after saving, to catch clashes across the whole tournament.
  const after = new Map<string, string | null>();
  for (const r of regs as R[]) {
    if (r.teamEntry) for (const m of r.teamEntry.members) after.set(m.playerId, m.inGameName);
    else if (r.playerId) after.set(r.playerId, r.inGameName);
  }
  const writes: { kind: "member" | "solo"; id: string; name: string | null }[] = [];
  for (const e of entries) {
    const reg = typeof e.registrationId === "string" ? byId.get(e.registrationId) : undefined;
    if (!reg || typeof e.playerId !== "string") return { error: "not_in_tournament" };
    const name = cleanInGameName(e.inGameName);
    if (name === "bad") return { error: "invalid", message: "An in-game name can be up to 40 characters." };
    const member = reg.teamEntry?.members.find((m) => m.playerId === e.playerId);
    if (reg.teamEntry ? !member : reg.playerId !== e.playerId) return { error: "not_in_tournament" };
    after.set(e.playerId, name);
    writes.push(member ? { kind: "member", id: member.id, name } : { kind: "solo", id: reg.id, name });
  }
  const clash = duplicateIgns([...after].map(([playerId, inGameName]) => ({ playerId, inGameName })));
  if (clash.length > 0) {
    return { error: "duplicate_names", message: `More than one player would be called ${clash.map((c) => `"${c}"`).join(", ")}. Make each name different.` };
  }

  await prisma.$transaction(
    writes.map((w) =>
      w.kind === "member"
        ? prisma.teamMember.update({ where: { id: w.id }, data: { inGameName: w.name } })
        : prisma.registration.update({ where: { id: w.id }, data: { inGameName: w.name } })
    )
  );
  return { ok: true, saved: writes.length };
}
