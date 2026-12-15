// Club tournament entries (Phase 2 roster-lock rule).
//
// A club team or solo roster player is entered into a tournament by the
// member of the club. This reuses registerForTournament's
// existing rules (open-registration check, duplicate check, entry fee /
// payment-proof handling) rather than duplicating them — it just resolves
// which PlayerProfiles to send and tags the resulting TeamEntry with the
// club.
//
// Roster-lock rule (spec §4): a club can add to / edit a tournament's entry
// only while that tournament is still accepting registrations. Once it's
// past that ("registration_closed", "in_progress", "completed",
// "cancelled"), the entry is frozen — only the organizer's manual-add can
// still change it (see manualAddRegistration in lib/services/tournaments.ts).
// The club's PERMANENT roster (ClubRoster/ClubTeam) is untouched by any of
// this and stays editable any time.

import { lockSeats, roomForOrganizerAdd } from "@/lib/services/rooms";
import { checkAgeGate } from "@/lib/services/age-gate";
import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/services/notifications";
import { registerForTournament, bumpRegistrationCount } from "@/lib/services/tournaments";
import { checkTierEntryGate } from "@/lib/services/competitive-tiers";
import {
  checkInstitutionGate,
  checkTeamRosterInstitution,
  reserveInstitutionSlot,
} from "@/lib/services/institutions";

export const CLUB_ENTRY_ERRORS = {
  validation_error: { status: 400, message: "Invalid input." },
  not_found: { status: 404, message: "Not found." },
  team_not_found: { status: 404, message: "Team not found." },
  player_not_found: { status: 404, message: "Player not found." },
  not_authorized: {
    status: 403,
    message: "Only a member of this club can do this.",
  },
  game_mismatch: { status: 400, message: "That team doesn't play this tournament's game." },
  mode_mismatch: { status: 400, message: "Solo players can't enter a team-mode tournament." },
  not_on_roster: { status: 400, message: "That player isn't on your roster for this game." },
  member_not_on_team: {
    status: 400,
    message: "Every selected player must be a current member of this team.",
  },
  too_many_members: { status: 400, message: "Too many players selected for this tournament." },
  too_few_members: { status: 400, message: "Select at least one player." },
  registration_closed: {
    status: 409,
    message: "Registration for this tournament is no longer open.",
  },
  full: { status: 409, message: "This tournament is full." },
  already_registered: { status: 409, message: "This team or player is already registered." },
  conditions_not_met: { status: 400, message: "Tick every entry condition first." },
  organizer_paused: { status: 409, message: "This organizer's paid registrations are paused while an admin reviews player reports." },
  payment_proof_required: { status: 400, message: "Proof of payment is required." },
  invalid_payment_proof: { status: 400, message: "That payment proof isn't valid. Upload the screenshot again." },
  payment_reference_required: { status: 400, message: "Enter the transaction ID shown on the payment receipt." },
  entry_locked: {
    status: 403,
    message: "This tournament has started — the entry can no longer be changed.",
  },
  not_club_entry: { status: 400, message: "This entry isn't linked to your club." },
  forbidden: { status: 403, message: "You don't own this tournament." },
  tier_gate: { status: 403, message: "Doesn't meet this tournament's competitive tier requirement." },
  consent_required: { status: 403, message: "A player on this entry needs a parent or guardian's approval before they can join." },
  guardian_payout_required: { status: 403, message: "A player on this entry needs their parent or guardian to add where prizes are paid." },
  age_restricted: { status: 403, message: "A player doesn't meet this tournament's minimum age." },
  birth_date_required: { status: 403, message: "A player needs to add their date of birth first." },
  institution_required: {
    status: 403,
    message: "This tournament is for verified students only.",
  },
  institution_id_required: { status: 400, message: "A student ID is required." },
  institution_id_expired: { status: 400, message: "The student ID has expired." },
  institution_mixed_team: {
    status: 400,
    message: "All players in a team must belong to the same institute.",
  },
  institution_quota_full: {
    status: 409,
    message: "That institute has no entries left in this tournament.",
  },
} as const;

export type ClubEntryErrorCode = keyof typeof CLUB_ENTRY_ERRORS;
type Fail = { error: ClubEntryErrorCode; message?: string };
function fail(error: ClubEntryErrorCode, message?: string): Fail {
  return { error, message };
}

// Statuses in which the club may still add to / edit its entry. Anything
// else (registration_closed, in_progress, completed, cancelled) is locked.
const ENTRY_EDITABLE_STATUSES = ["published", "registration_open"];

interface ActingClub {
  id: string;
  userId: string; // the club owner's account
}

// Who may act for a given ClubTeam: the club owner, or any player on THAT team (the captain, a teammate,
// a substitute), so the team can still enter when its captain isn't available. Players from the club's
// other teams can't. Returns the club (for registerForTournament's clubId) or a failure.
export async function resolveTeamActor(
  userId: string,
  teamId: string
): Promise<{ club: ActingClub } | Fail> {
  const team = await prisma.clubTeam.findUnique({
    where: { id: teamId },
    include: { club: { select: { id: true, userId: true, status: true } } },
  });
  if (!team) return fail("team_not_found");
  if (team.club.status !== "approved") return fail("not_authorized");

  if (team.club.userId === userId) return { club: team.club };

  const member = await prisma.clubRoster.findFirst({
    where: { clubId: team.club.id, teamId: team.id, player: { userId } },
    select: { id: true },
  });
  if (member) return { club: team.club };

  return fail("not_authorized");
}

// Who may act for a club's SOLO roster spot in a given game: only the club
// owner (a solo "team" has no captain concept — there's nothing to captain).
async function resolveClubOwner(userId: string): Promise<{ club: ActingClub } | Fail> {
  const club = await prisma.clubProfile.findUnique({ where: { userId } });
  if (!club || club.status !== "approved") return fail("not_authorized");
  return { club };
}

function memberCap(mode: "solo" | "duo" | "squad", maxTeamSize: number | null) {
  if (mode === "solo") return 1;
  if (mode === "duo") return 2;
  return maxTeamSize ?? Infinity;
}

// ------------------------------------------------------------
// Submit a new entry
// ------------------------------------------------------------

export async function submitClubTeamEntry(
  userId: string,
  tournamentId: string,
  teamId: string,
  memberPlayerIds: string[],
  opts: { paymentProofUrl?: string; paymentReference?: string; customFieldResponses?: unknown; roomId?: string; booking?: { id?: string; checkProof: boolean } } = {}
) {
  const actor = await resolveTeamActor(userId, teamId);
  if ("error" in actor) return actor;

  const [tournament, team] = await Promise.all([
    prisma.tournament.findUnique({ where: { id: tournamentId } }),
    prisma.clubTeam.findUnique({ where: { id: teamId } }),
  ]);
  if (!tournament) return fail("not_found");
  if (!team) return fail("team_not_found");
  if (team.gameId !== tournament.gameId) return fail("game_mismatch");
  if (tournament.mode === "solo") return fail("mode_mismatch");

  const ids = [...new Set(memberPlayerIds)];
  if (ids.length === 0) return fail("too_few_members");
  if (ids.length > memberCap(tournament.mode, tournament.maxTeamSize)) {
    return fail("too_many_members");
  }

  const rosterMembers = await prisma.clubRoster.findMany({ where: { teamId } });
  const rosterIds = new Set(rosterMembers.map((m) => m.playerId));
  if (!ids.every((id) => rosterIds.has(id))) return fail("member_not_on_team");

  const result = await registerForTournament({
    tournamentId,
    playerId: ids[0],
    teamMemberPlayerIds: ids.slice(1),
    teamName: team.name,
    clubTeamId: teamId,
    // Club entries rely on every member's verified profile; the per-tournament
    // ID photo is for individual self-registration only.
    skipInstitutionProof: true,
    paymentProofUrl: opts.paymentProofUrl,
    paymentReference: opts.paymentReference,
    payerUserId: userId,
    customFieldResponses: opts.customFieldResponses,
    roomId: opts.roomId,
    booking: opts.booking,
  });
  if ("error" in result) return result as { error: string };

  // registerForTournament doesn't know about clubs — tag the TeamEntry it
  // just created so it shows the club tag/logo and can be found later.
  await prisma.teamEntry.update({
    where: { id: result.data.teamEntryId! },
    data: { clubId: actor.club.id, clubTeamId: teamId },
  });

  // Any club member can enter a team, so tell the owner when it wasn't the owner who did. (A booking
  // sends one note for all its sessions instead of one per session.)
  if (actor.club.userId !== userId && !opts.booking) {
    const who = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
    const name = who && !who.displayName.includes("@") ? who.displayName : "A club member";
    await notify(actor.club.userId, {
      type: "club",
      title: "A club member entered a team",
      body: `${name} entered ${team.name} in ${tournament.name}.`,
      href: "/club/dashboard",
    }).catch(() => undefined);
  }

  return { data: result.data };
}

export async function submitClubSoloEntry(
  userId: string,
  tournamentId: string,
  playerId: string,
  opts: { paymentProofUrl?: string; paymentReference?: string; customFieldResponses?: unknown; roomId?: string } = {}
) {
  const actor = await resolveClubOwner(userId);
  if ("error" in actor) return actor;

  const [tournament, rosterRow] = await Promise.all([
    prisma.tournament.findUnique({ where: { id: tournamentId } }),
    prisma.clubRoster.findUnique({ where: { playerId } }),
  ]);
  if (!tournament) return fail("not_found");
  if (tournament.mode !== "solo") return fail("mode_mismatch");
  if (!rosterRow || rosterRow.clubId !== actor.club.id || rosterRow.teamId !== null) {
    return fail("not_on_roster");
  }
  if (rosterRow.gameId !== tournament.gameId) return fail("not_on_roster");

  // Solo entries have no TeamEntry to tag — nothing club-specific is stored
  // on the Registration itself. The club tag on solo entries is resolved at
  // display time from the player's current ClubRoster row.
  return registerForTournament({
    tournamentId,
    playerId,
    skipInstitutionProof: true,
    paymentProofUrl: opts.paymentProofUrl,
    paymentReference: opts.paymentReference,
    payerUserId: userId,
    customFieldResponses: opts.customFieldResponses,
    roomId: opts.roomId,
  });
}

// ------------------------------------------------------------
// Edit an existing entry's members (pre-lock only)
// ------------------------------------------------------------

export async function updateClubTeamEntryMembers(
  userId: string,
  teamEntryId: string,
  memberPlayerIds: string[]
) {
  const entry = await prisma.teamEntry.findUnique({
    where: { id: teamEntryId },
    include: { tournament: true },
  });
  if (!entry) return fail("not_found");
  if (!entry.clubTeamId || !entry.clubId) return fail("not_club_entry");

  const actor = await resolveTeamActor(userId, entry.clubTeamId);
  if ("error" in actor) return actor;
  if (actor.club.id !== entry.clubId) return fail("not_authorized");

  if (!ENTRY_EDITABLE_STATUSES.includes(entry.tournament.status)) {
    return fail("entry_locked");
  }

  const ids = [...new Set(memberPlayerIds)];
  if (ids.length === 0) return fail("too_few_members");
  if (ids.length > memberCap(entry.tournament.mode, entry.tournament.maxTeamSize)) {
    return fail("too_many_members");
  }

  const rosterMembers = await prisma.clubRoster.findMany({ where: { teamId: entry.clubTeamId } });
  const rosterIds = new Set(rosterMembers.map((m) => m.playerId));
  if (!ids.every((id) => rosterIds.has(id))) return fail("member_not_on_team");

  // Institution-only: the team keeps playing for its one institute.
  const entryReg = await prisma.registration.findUnique({
    where: { teamEntryId },
    select: { institutionId: true },
  });
  const rosterCheck = await checkTeamRosterInstitution(
    entry.tournamentId,
    ids,
    entryReg?.institutionId ?? null
  );
  if ("error" in rosterCheck) return fail(rosterCheck.error, rosterCheck.message);

  await prisma.$transaction([
    prisma.teamMember.deleteMany({ where: { teamEntryId } }),
    prisma.teamMember.createMany({
      data: ids.map((playerId) => ({ teamEntryId, playerId })),
    }),
  ]);

  return { data: { teamEntryId, memberPlayerIds: ids } };
}

// ------------------------------------------------------------
// Reads
// ------------------------------------------------------------

// Powers "Register your club team" on the join page: which of the caller's
// club teams/solo roster spot are eligible for this tournament, and whether
// they already have an entry.
export async function getClubEntryOptions(userId: string, tournamentId: string) {
  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } });
  if (!tournament) return null;

  const club = await prisma.clubProfile.findUnique({ where: { userId } });

  // Clubs this person is in: the one they own, and the one whose roster they are on.
  const memberClubIds = (
    await prisma.clubRoster.findMany({ where: { player: { userId } }, select: { clubId: true } })
  ).map((r) => r.clubId);

  if (!club && memberClubIds.length === 0) return null;

  const editable = ENTRY_EDITABLE_STATUSES.includes(tournament.status);

  if (tournament.mode === "solo") {
    if (!club || club.status !== "approved") return { editable, teams: [], soloEntry: null };
    const rosterRow = await prisma.clubRoster.findFirst({
      where: { clubId: club.id, gameId: tournament.gameId, teamId: null },
    });
    if (!rosterRow) return { editable, teams: [], soloEntry: null };

    // Active only — a rejected/disqualified/withdrawn registration frees the player up
    // to be shown as available again, not permanently "already registered". Someone waiting
    // for a seat is still "registered": they hold a place in the queue.
    const existing = await prisma.registration.findFirst({
      where: { tournamentId, playerId: rosterRow.playerId, status: { in: ["pending", "approved", "waitlisted"] } },
    });
    return {
      editable,
      teams: [],
      soloEntry: { playerId: rosterRow.playerId, alreadyRegistered: !!existing },
    };
  }

  // Any team of the game in any approved club they own or belong to: every club member can enter it.
  const approvedClubIds = (
    await prisma.clubProfile.findMany({
      where: { status: "approved", OR: [{ userId }, { id: { in: memberClubIds } }] },
      select: { id: true },
    })
  ).map((c) => c.id);
  const teamIds = new Set(
    (
      await prisma.clubTeam.findMany({
        where: { clubId: { in: approvedClubIds }, gameId: tournament.gameId },
        select: { id: true },
      })
    ).map((t) => t.id)
  );

  const teams = await prisma.clubTeam.findMany({
    where: { id: { in: [...teamIds] }, gameId: tournament.gameId },
    include: { members: { include: { player: { include: { user: true } } } } },
  });

  // Only an active (pending/approved) registration counts as "our current
  // entry" — a rejected/disqualified one has freed its slot (see
  // registerForTournament) and shouldn't block a fresh submission by
  // showing as if it still holds a spot.
  const entries = await prisma.teamEntry.findMany({
    where: {
      tournamentId,
      clubTeamId: { in: teams.map((t) => t.id) },
      registration: { status: { in: ["pending", "approved", "waitlisted"] } },
    },
    select: { id: true, clubTeamId: true, members: { select: { playerId: true } }, registration: { select: { id: true, status: true } } },
  });
  const entryByTeam = new Map(entries.map((e) => [e.clubTeamId!, e]));

  return {
    editable,
    soloEntry: null,
    teams: teams.map((t) => {
      const entry = entryByTeam.get(t.id);
      return {
        id: t.id,
        name: t.name,
        members: t.members.map((m) => ({
          id: m.playerId,
          name: m.player.user.displayName.includes("@")
            ? `${m.player.firstName ?? ""} ${m.player.lastName ?? ""}`.trim() || "Player"
            : m.player.user.displayName,
          role: m.role,
        })),
        entry: entry
          ? {
              id: entry.id,
              memberPlayerIds: entry.members.map((m) => m.playerId),
              registrationId: entry.registration?.id ?? null,
              waitlisted: entry.registration?.status === "waitlisted",
            }
          : null,
      };
    }),
  };
}

// ------------------------------------------------------------
// Organizer override (roster-lock's escape valve — spec §4)
//
// The organizer may add a club team or solo roster player to a tournament
// "at any point (before/during/after normal registration)", same as the
// existing manualAddRegistration for individual players. This bypasses the
// registration-window and roster-lock checks above (but not membership
// validity — the players still have to actually be on that club's roster).
// ------------------------------------------------------------

export async function manualAddClubTeamEntry(
  tournamentId: string,
  organizerId: string,
  clubTeamId: string,
  memberPlayerIds: string[],
  paymentStatus: "paid" | "waived" = "waived"
) {
  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } });
  if (!tournament) return fail("not_found");
  if (tournament.organizerId !== organizerId) return fail("forbidden");
  if (tournament.mode === "solo") return fail("mode_mismatch");

  const team = await prisma.clubTeam.findUnique({
    where: { id: clubTeamId },
    include: { club: true },
  });
  if (!team) return fail("team_not_found");
  if (team.gameId !== tournament.gameId) return fail("game_mismatch");

  const ids = [...new Set(memberPlayerIds)];
  if (ids.length === 0) return fail("too_few_members");
  if (ids.length > memberCap(tournament.mode, tournament.maxTeamSize)) {
    return fail("too_many_members");
  }

  const rosterMembers = await prisma.clubRoster.findMany({ where: { teamId: clubTeamId } });
  const rosterIds = new Set(rosterMembers.map((m) => m.playerId));
  if (!ids.every((id) => rosterIds.has(id))) return fail("member_not_on_team");

  // Active only, and check team members too — Registration.playerId is null
  // for team entries, so a plain playerId match alone would miss another
  // team's roster already holding one of these players in this tournament
  // (same gap as registerForTournament in lib/services/tournaments.ts).
  const alreadyIn = await prisma.registration.findFirst({
    where: {
      tournamentId,
      status: { in: ["pending", "approved", "waitlisted"] },
      OR: [
        { playerId: { in: ids } },
        { teamEntry: { members: { some: { playerId: { in: ids } } } } },
      ],
    },
  });
  if (alreadyIn) return fail("already_registered");

  // Same age gate as self-registration, for every member of the team.
  const ageGate = await checkAgeGate(tournamentId, ids);
  if ("error" in ageGate) return fail(ageGate.error, ageGate.message);

  // Same tier entry gate as self-registration (spec §9), checked against
  // the club TEAM's rating (not any one member's) — see checkTierEntryGate.
  const gate = await checkTierEntryGate(tournamentId, { clubTeamId });
  if ("error" in gate && gate.error === "tier_gate") return fail("tier_gate", gate.message);

  // Institution-only: every member must be verified (organizer vouching
  // skips the per-tournament proof, not the verification itself).
  const instGate = await checkInstitutionGate(tournamentId, ids, { skipProof: true });
  if ("error" in instGate) return fail(instGate.error, instGate.message);

  const registration = await prisma.$transaction(async (tx) => {
    // Re-check the institute's entry limit under a lock (see reserveInstitutionSlot).
    const full = await reserveInstitutionSlot(tx, tournamentId, instGate.institutionId);
    if (full) return full;
    await lockSeats(tx, tournamentId);
    const roomId = await roomForOrganizerAdd(tx, tournamentId);
    const teamEntry = await tx.teamEntry.create({
      data: {
        tournamentId,
        name: team.name,
        clubId: team.clubId,
        clubTeamId,
        members: { create: ids.map((playerId) => ({ playerId })) },
      },
    });
    return tx.registration.create({
      data: {
        tournamentId,
        teamEntryId: teamEntry.id,
        roomId,
        status: "approved",
        approvedAt: new Date(),
        addedBy: "organizer",
        paymentStatus,
        routedInstitutionId: instGate.routedInstitutionId,
        institutionId: instGate.institutionId,
      },
    });
  });

  if ("error" in registration) return fail(registration.error, registration.message);
  await bumpRegistrationCount(tournamentId);
  return { data: registration };
}

export async function manualAddClubSoloEntry(
  tournamentId: string,
  organizerId: string,
  playerId: string,
  paymentStatus: "paid" | "waived" = "waived"
) {
  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } });
  if (!tournament) return fail("not_found");
  if (tournament.organizerId !== organizerId) return fail("forbidden");
  if (tournament.mode !== "solo") return fail("mode_mismatch");

  const rosterRow = await prisma.clubRoster.findUnique({ where: { playerId } });
  if (!rosterRow || rosterRow.teamId !== null) return fail("not_on_roster");
  if (rosterRow.gameId !== tournament.gameId) return fail("not_on_roster");

  const existing = await prisma.registration.findFirst({
    where: { tournamentId, playerId, status: { in: ["pending", "approved", "waitlisted"] } },
  });
  if (existing) return fail("already_registered");

  const ageGate = await checkAgeGate(tournamentId, [playerId], { selfPlayerId: playerId });
  if ("error" in ageGate) return fail(ageGate.error, ageGate.message);

  const gate = await checkTierEntryGate(tournamentId, { playerId });
  if ("error" in gate && gate.error === "tier_gate") return fail("tier_gate", gate.message);

  const instGate = await checkInstitutionGate(tournamentId, [playerId], {
    skipProof: true,
    selfPlayerId: playerId,
  });
  if ("error" in instGate) return fail(instGate.error, instGate.message);

  const registration = await prisma.$transaction(async (tx) => {
    const full = await reserveInstitutionSlot(tx, tournamentId, instGate.institutionId);
    if (full) return full;
    await lockSeats(tx, tournamentId);
    const roomId = await roomForOrganizerAdd(tx, tournamentId);
    return tx.registration.create({
      data: {
        tournamentId,
        playerId,
        roomId,
        status: "approved",
        approvedAt: new Date(),
        addedBy: "organizer",
        paymentStatus,
        routedInstitutionId: instGate.routedInstitutionId,
        institutionId: instGate.institutionId,
      },
    });
  });
  if ("error" in registration) return fail(registration.error, registration.message);

  await bumpRegistrationCount(tournamentId);
  return { data: registration };
}

// ------------------------------------------------------------
// Organizer-side search (manual-add search box)
// ------------------------------------------------------------

function displayName(p: { firstName: string | null; lastName: string | null; user: { displayName: string } }) {
  const dn = p.user.displayName;
  if (!dn.includes("@")) return dn;
  const full = `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim();
  return full || "Player";
}

export interface ClubTeamCandidate {
  kind: "team";
  teamId: string;
  teamName: string;
  clubName: string;
  members: { id: string; name: string; role: "player" | "substitute" }[];
}
export interface ClubSoloCandidate {
  kind: "solo";
  playerId: string;
  playerName: string;
  clubName: string;
}

// Lets an organizer find a club team or solo roster player to manually add,
// by club name or team/player name — so manual-add doesn't require knowing
// raw IDs. Scoped to the tournament's game and mode, and to approved clubs
// only. Requires 2+ characters; excludes email-derived display names.
export async function searchClubEntryCandidates(
  tournamentId: string,
  query: string
): Promise<(ClubTeamCandidate | ClubSoloCandidate)[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } });
  if (!tournament) return [];

  if (tournament.mode === "solo") {
    const rows = await prisma.clubRoster.findMany({
      where: {
        gameId: tournament.gameId,
        teamId: null,
        club: { status: "approved" },
        OR: [
          { club: { clubName: { contains: q, mode: "insensitive" } } },
          { player: { firstName: { contains: q, mode: "insensitive" } } },
          { player: { lastName: { contains: q, mode: "insensitive" } } },
          {
            player: {
              user: {
                AND: [
                  { displayName: { contains: q, mode: "insensitive" } },
                  { NOT: { displayName: { contains: "@" } } },
                ],
              },
            },
          },
        ],
      },
      include: { player: { include: { user: true } }, club: { select: { clubName: true } } },
      take: 8,
    });
    return rows.map((r) => ({
      kind: "solo" as const,
      playerId: r.playerId,
      playerName: displayName(r.player),
      clubName: r.club.clubName,
    }));
  }

  const teams = await prisma.clubTeam.findMany({
    where: {
      gameId: tournament.gameId,
      club: { status: "approved" },
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { club: { clubName: { contains: q, mode: "insensitive" } } },
      ],
    },
    include: {
      club: { select: { clubName: true } },
      members: { include: { player: { include: { user: true } } } },
    },
    take: 8,
  });
  return teams.map((t) => ({
    kind: "team" as const,
    teamId: t.id,
    teamName: t.name,
    clubName: t.club.clubName,
    members: t.members.map((m) => ({ id: m.playerId, name: displayName(m.player), role: m.role })),
  }));
}
