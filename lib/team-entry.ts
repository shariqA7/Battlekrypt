// Team games (duo and squad) can only be entered through a club team. A single player can't join
// one alone: they need a club (free to create) with a team for that game. Then the club owner, or any
// player on that team (the captain, a teammate, a substitute), can enter the team. Solo games are unaffected.
//
// Pure rules (no database, no React). lib/services/team-entry.ts gathers the facts for a person.

export const requiresClubTeam = (mode: string | null | undefined) => mode === "duo" || mode === "squad";

export type TeamEntryFacts = {
  ownsClub: boolean;
  ownedClubApproved: boolean;
  /** They own an approved club with a team for this game, or play on a team of this game themselves. */
  hasEligibleTeam: boolean;
  /** On any club's roster, for any game. */
  onClubRoster: boolean;
  /** A club they are on the roster of has a team for this game (maybe one they aren't on). */
  clubHasTeamForGame?: boolean;
};

/**
 * ready             -> can enter a team right now
 * no_team_for_game  -> in a club, but the club has no team for this game
 * not_on_team       -> the club has a team for this game, but they aren't on it
 * club_pending      -> owns a club that isn't approved yet
 * no_club           -> no club at all: create one
 */
export type TeamEntryState = "ready" | "no_team_for_game" | "not_on_team" | "club_pending" | "no_club";

export function teamEntryState(f: TeamEntryFacts): TeamEntryState {
  if (f.hasEligibleTeam) return "ready";
  if (f.ownsClub) return f.ownedClubApproved ? "no_team_for_game" : "club_pending";
  if (f.onClubRoster) return f.clubHasTeamForGame ? "not_on_team" : "no_team_for_game";
  return "no_club";
}
